import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  deriveOpenApiCases,
  loadOpenApi,
  resolvePointer,
  runContract,
  validateSchema,
} from "../src/checks/contract.ts";
import type { ResolvedTarget } from "../src/config.ts";
import { startStaticServer, type StaticServer } from "../src/server.ts";
import { FIXTURE_ROOT, OPENAPI_PATH } from "./helpers.ts";

let server: StaticServer;

beforeAll(async () => {
  server = await startStaticServer({
    root: FIXTURE_ROOT,
    port: 0,
    routes: [
      {
        path: "/api/health",
        method: "GET",
        status: 200,
        json: { status: "ok", version: "1.0.0" },
      },
      {
        path: "/api/items",
        method: "GET",
        status: 200,
        json: [
          { id: 1, name: "widget", enabled: true },
          { id: 2, name: "gadget", enabled: false },
        ],
      },
      {
        path: "/api/echo",
        method: "POST",
        status: 201,
        json: { received: true },
      },
    ],
  });
});

afterAll(async () => {
  await server?.stop();
});

function target(overrides: Partial<ResolvedTarget> = {}): ResolvedTarget {
  return {
    name: "fixture",
    baseUrl: server.url,
    paths: ["/"],
    viewports: [{ name: "desktop", width: 1280, height: 800 }],
    checks: {
      title: true,
      landmarks: true,
      console: true,
      overflow: true,
      a11y: true,
      links: true,
      vitals: true,
      screenshot: true,
    },
    budgets: {},
    retries: 0,
    timeoutMs: 5000,
    optional: false,
    requiredLandmarks: ["main"],
    contract: {
      openapi: OPENAPI_PATH,
      cases: [
        {
          name: "health",
          method: "GET",
          path: "/api/health",
          assertions: [
            { type: "json", pointer: "/status", equals: "ok" },
            { type: "bodyContains", value: "1.0.0" },
          ],
        },
      ],
    },
    ...overrides,
  };
}

const options = { timeoutMs: 5000, retries: 0, retryDelayMs: 10 };

describe("OpenAPI schema subset", () => {
  test("resolves JSON pointers and escaped segments", () => {
    const value = { a: { "b/c": [{ "~d": 7 }] } };
    expect(resolvePointer(value, "/a/b~1c/0/~0d")).toEqual({ found: true, value: 7 });
    expect(resolvePointer(value, "/a/missing")).toEqual({ found: false });
    expect(resolvePointer([10, 20], "/1")).toEqual({ found: true, value: 20 });
    expect(resolvePointer({}, "")).toEqual({ found: true, value: {} });
  });

  test("validates required properties, types, arrays and refs", () => {
    const doc = {
      components: {
        schemas: {
          Item: {
            type: "object",
            required: ["id", "name"],
            properties: { id: { type: "integer", minimum: 1 }, name: { type: "string", minLength: 2 } },
          },
        },
      },
    };
    expect(validateSchema({ id: 1, name: "ok" }, { $ref: "#/components/schemas/Item" }, doc)).toEqual([]);
    const errors = validateSchema({ id: 0, name: "x" }, { $ref: "#/components/schemas/Item" }, doc);
    expect(errors).toContain("$.id: 0 is below minimum 1");
    expect(errors).toContain("$.name: string is shorter than minLength 2");
    expect(validateSchema({}, { type: "array" })).toEqual(["$: expected array, received object"]);
  });

  test("supports enum, nullable, anyOf and pattern constraints", () => {
    expect(validateSchema("ok", { type: "string", enum: ["ok", "down"] })).toEqual([]);
    expect(validateSchema("other", { type: "string", enum: ["ok"] })).toHaveLength(1);
    expect(validateSchema(null, { type: "object", nullable: true })).toEqual([]);
    expect(validateSchema(3, { anyOf: [{ type: "string" }, { type: "integer" }] })).toEqual([]);
    expect(validateSchema(1.5, { anyOf: [{ type: "string" }, { type: "integer" }] })).toHaveLength(1);
    expect(validateSchema("v1", { type: "string", pattern: "^v\\d+$" })).toEqual([]);
    expect(validateSchema("x1", { type: "string", pattern: "^v\\d+$" })).toHaveLength(1);
  });

  test("derives GET operations from OpenAPI without duplicating explicit cases", () => {
    const doc = loadOpenApi(OPENAPI_PATH);
    const cases = deriveOpenApiCases(doc, [
      {
        name: "health",
        method: "GET",
        path: "/api/health",
        assertions: [],
        expectStatus: 200,
      },
    ]);
    expect(cases.map((item) => `${item.method} ${item.path}`)).toEqual(["GET /api/items"]);
    expect(cases[0]!.expectStatus).toBe(200);
    expect(cases[0]!.fromOpenApi).toBe(true);
  });
});

describe("contract runner", () => {
  test("passes HTTP assertions and OpenAPI response schemas", async () => {
    const checks = await runContract(target(), options);
    const byId = new Map(checks.map((check) => [check.id, check]));
    expect(byId.get("contract.health")?.status).toBe("pass");
    expect(byId.get("contract.health.schema")?.status).toBe("pass");
    expect(byId.get("contract.health.assertion1")?.status).toBe("pass");
    expect(byId.get("contract.health.assertion2")?.status).toBe("pass");
    expect(byId.get("contract.openapi GET /api/items")?.status).toBe("pass");
    expect(byId.get("contract.openapi GET /api/items.schema")?.status).toBe("pass");
    expect(checks.filter((check) => check.status === "fail")).toEqual([]);
  });

  test("reports status, pointer and header mismatches", async () => {
    const checks = await runContract(
      target({
        contract: {
          cases: [
            {
              name: "wrong-status",
              method: "GET",
              path: "/api/health",
              expectStatus: 418,
              assertions: [],
            },
            {
              name: "wrong-pointer",
              method: "GET",
              path: "/api/health",
              expectStatus: 200,
              assertions: [{ type: "json", pointer: "/missing", equals: 1 }],
            },
            {
              name: "wrong-header",
              method: "GET",
              path: "/api/health",
              expectStatus: 200,
              assertions: [{ type: "header", name: "x-absent", equals: "yes" }],
            },
            {
              name: "echo",
              method: "POST",
              path: "/api/echo",
              expectStatus: 201,
              jsonBody: { hello: "world" },
              assertions: [
                { type: "header", name: "content-type", equals: "application/json; charset=utf-8" },
                { type: "bodyContains", value: "received" },
              ],
            },
          ],
        },
      }),
      options,
    );
    const byId = new Map(checks.map((check) => [check.id, check]));
    expect(byId.get("contract.wrong-status")?.status).toBe("fail");
    expect(byId.get("contract.wrong-status")?.message).toContain("expected 418");
    expect(byId.get("contract.wrong-pointer.assertion1")?.status).toBe("fail");
    expect(byId.get("contract.wrong-header.assertion1")?.status).toBe("fail");
    expect(byId.get("contract.echo")?.status).toBe("pass");
    expect(byId.get("contract.echo.assertion1")?.status).toBe("pass");
  });

  test("fails cleanly when the OpenAPI document cannot be read", async () => {
    const checks = await runContract(
      target({ contract: { openapi: "/nonexistent/openapi.json", cases: [] } }),
      options,
    );
    expect(checks).toHaveLength(1);
    expect(checks[0]!.id).toBe("contract.openapi");
    expect(checks[0]!.status).toBe("fail");
  });

  test("skips targets without contract configuration", async () => {
    const checks = await runContract(target({ contract: undefined }), options);
    expect(checks).toEqual([
      { id: "contract", status: "skip", message: "target has no contract configuration" },
    ]);
  });
});
