import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { startStaticServer, type StaticServer } from "../src/server.ts";
import { FIXTURE_ROOT } from "./helpers.ts";

let server: StaticServer;

beforeAll(async () => {
  server = await startStaticServer({ root: FIXTURE_ROOT, port: 0 });
});

afterAll(async () => {
  await server?.stop();
});

describe("static fixture server", () => {
  test("serves index.html at the root", async () => {
    const response = await fetch(`${server.url}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toContain("<title>Assay fixture: overview</title>");
  });

  test("serves nested files with the right MIME type and supports HEAD", async () => {
    const css = await fetch(`${server.url}/styles.css`);
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");

    const head = await fetch(`${server.url}/docs.html`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });

  test("returns 404 for missing files and never falls back to index", async () => {
    const response = await fetch(`${server.url}/missing-page.html`);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("not found");
  });

  test("blocks path traversal", async () => {
    const response = await fetch(`${server.url}/..%2f..%2fpackage.json`);
    expect(response.status).toBe(403);
  });

  test("rejects unsupported methods", async () => {
    const response = await fetch(`${server.url}/`, { method: "POST" });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
  });

  test("serves inline mock routes with JSON", async () => {
    const local = await startStaticServer({
      root: FIXTURE_ROOT,
      port: 0,
      routes: [
        {
          path: "/api/health",
          method: "GET",
          status: 200,
          json: { status: "ok" },
          headers: { "x-fixture": "yes" },
        },
      ],
    });
    try {
      const response = await fetch(`${local.url}/api/health`);
      expect(response.status).toBe(200);
      expect(response.headers.get("x-fixture")).toBe("yes");
      expect(await response.json()).toEqual({ status: "ok" });
    } finally {
      await local.stop();
    }
  });

  test("reports a clear error for a missing root", async () => {
    await expect(startStaticServer({ root: "/definitely/not/here" })).rejects.toThrow(
      /static root does not exist/,
    );
    expect(existsSync(FIXTURE_ROOT)).toBe(true);
  });
});
