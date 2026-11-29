import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { ContractCase, ResolvedTarget } from "../config.ts";
import { withRetry } from "../retry.ts";
import type { CheckResult } from "../types.ts";

type JsonObject = Record<string, unknown>;

interface OpenApiDoc {
  paths?: Record<string, Record<string, unknown>>;
  components?: { schemas?: Record<string, unknown> };
  [key: string]: unknown;
}

export function resolvePointer(value: unknown, pointer: string): { found: boolean; value?: unknown } {
  if (pointer === "" || pointer === "/") return { found: true, value };
  if (!pointer.startsWith("/")) return { found: false };
  let current: unknown = value;
  for (const rawPart of pointer.slice(1).split("/")) {
    const part = rawPart.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return { found: false };
      }
      current = current[index];
    } else if (current !== null && typeof current === "object") {
      if (!(part in (current as JsonObject))) return { found: false };
      current = (current as JsonObject)[part];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: current };
}

function resolveRef(doc: OpenApiDoc, schema: unknown): unknown {
  let current = schema;
  const seen = new Set<string>();
  while (current && typeof current === "object" && typeof (current as JsonObject).$ref === "string") {
    const ref = (current as JsonObject).$ref as string;
    if (!ref.startsWith("#/") || seen.has(ref)) return current;
    seen.add(ref);
    current = resolvePointer(doc, ref.slice(1)).value;
  }
  return current;
}

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

/** Minimal JSON Schema subset used for OpenAPI response bodies. */
export function validateSchema(
  value: unknown,
  schema: unknown,
  doc: OpenApiDoc = {},
  path = "$",
): string[] {
  const resolved = resolveRef(doc, schema);
  if (!resolved || typeof resolved !== "object") return [];
  const spec = resolved as JsonObject;
  const errors: string[] = [];

  if (spec.nullable === true && value === null) return [];
  if (Array.isArray(spec.allOf)) {
    for (const sub of spec.allOf) errors.push(...validateSchema(value, sub, doc, path));
  }
  if (Array.isArray(spec.oneOf) || Array.isArray(spec.anyOf)) {
    const options = (spec.oneOf ?? spec.anyOf) as unknown[];
    const failures = options.map((option) => validateSchema(value, option, doc, path));
    const passing = failures.filter((failure) => failure.length === 0).length;
    if (spec.oneOf && passing !== 1) {
      errors.push(`${path}: expected exactly one oneOf branch to match, matched ${passing}`);
    } else if (spec.anyOf && passing === 0) {
      errors.push(`${path}: no anyOf branch matched`);
    }
    return errors;
  }
  if (Array.isArray(spec.enum) && !spec.enum.some((entry) => isDeepStrictEqual(entry, value))) {
    errors.push(`${path}: value is not one of the allowed enum values`);
  }
  if ("const" in spec && !isDeepStrictEqual(spec.const, value)) {
    errors.push(`${path}: value does not match const`);
  }

  const declared = spec.type;
  if (declared !== undefined) {
    const types = Array.isArray(declared) ? declared.map(String) : [String(declared)];
    const actual = typeOf(value);
    const matches = types.some((type) =>
      type === actual || (type === "number" && actual === "integer"),
    );
    if (!matches) {
      errors.push(`${path}: expected ${types.join(" | ")}, received ${actual}`);
      return errors;
    }
  }

  if (typeOf(value) === "object") {
    const object = value as JsonObject;
    const required = Array.isArray(spec.required) ? spec.required.map(String) : [];
    for (const key of required) {
      if (!(key in object)) errors.push(`${path}: missing required property "${key}"`);
    }
    const properties =
      spec.properties && typeof spec.properties === "object"
        ? (spec.properties as Record<string, unknown>)
        : {};
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (key in object) {
        errors.push(...validateSchema(object[key], propertySchema, doc, `${path}.${key}`));
      }
    }
  }

  if (Array.isArray(value)) {
    if (spec.items !== undefined) {
      value.forEach((item, index) => {
        errors.push(...validateSchema(item, spec.items, doc, `${path}[${index}]`));
      });
    }
    if (typeof spec.minItems === "number" && value.length < spec.minItems) {
      errors.push(`${path}: expected at least ${spec.minItems} items, received ${value.length}`);
    }
  }

  if (typeof value === "number") {
    if (typeof spec.minimum === "number" && value < spec.minimum) {
      errors.push(`${path}: ${value} is below minimum ${spec.minimum}`);
    }
    if (typeof spec.maximum === "number" && value > spec.maximum) {
      errors.push(`${path}: ${value} is above maximum ${spec.maximum}`);
    }
  }

  if (typeof value === "string") {
    if (typeof spec.minLength === "number" && value.length < spec.minLength) {
      errors.push(`${path}: string is shorter than minLength ${spec.minLength}`);
    }
    if (typeof spec.pattern === "string") {
      try {
        if (!new RegExp(spec.pattern).test(value)) {
          errors.push(`${path}: string does not match pattern ${spec.pattern}`);
        }
      } catch {
        // Ignore invalid patterns from third-party documents.
      }
    }
  }

  return errors;
}

function responseSchema(
  doc: OpenApiDoc,
  operation: JsonObject,
  status: number,
): unknown | undefined {
  const responses = (operation.responses ?? {}) as Record<string, unknown>;
  const response = (responses[String(status)] ?? responses.default) as JsonObject | undefined;
  if (!response) return undefined;
  const content = (response.content ?? {}) as Record<string, JsonObject>;
  const json = content["application/json"];
  return json?.schema;
}

function declaredStatus(operation: JsonObject): number | undefined {
  const responses = Object.keys((operation.responses ?? {}) as Record<string, unknown>);
  const success = responses
    .filter((key) => /^2\d\d$/.test(key))
    .map(Number)
    .sort((a, b) => a - b);
  return success[0];
}

export interface DerivedContractCase extends ContractCase {
  fromOpenApi: true;
}

export function loadOpenApi(path: string): OpenApiDoc {
  return JSON.parse(readFileSync(path, "utf8")) as OpenApiDoc;
}

export function deriveOpenApiCases(doc: OpenApiDoc, existing: ContractCase[]): DerivedContractCase[] {
  const covered = new Set(existing.map((item) => `${item.method} ${item.path}`));
  const derived: DerivedContractCase[] = [];
  for (const [path, rawItem] of Object.entries(doc.paths ?? {})) {
    if (!rawItem || typeof rawItem !== "object") continue;
    for (const method of ["get", "post", "put", "patch", "delete", "head"] as const) {
      const operation = (rawItem as JsonObject)[method];
      if (!operation || typeof operation !== "object") continue;
      const key = `${method.toUpperCase()} ${path}`;
      if (covered.has(key)) continue;
      const status = declaredStatus(operation as JsonObject);
      if (status === undefined) continue;
      derived.push({
        name: `openapi ${method.toUpperCase()} ${path}`,
        method: method.toUpperCase() as ContractCase["method"],
        path,
        expectStatus: status,
        assertions: [],
        fromOpenApi: true,
      });
    }
  }
  return derived.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

export interface ContractOptions {
  timeoutMs: number;
  retries: number;
  retryDelayMs: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export async function runContract(
  target: ResolvedTarget,
  options: ContractOptions,
): Promise<CheckResult[]> {
  const contract = target.contract;
  if (!contract) {
    return [
      {
        id: "contract",
        status: "skip",
        message: "target has no contract configuration",
      },
    ];
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  let doc: OpenApiDoc | undefined;
  const checks: CheckResult[] = [];

  if (contract.openapi) {
    try {
      doc = loadOpenApi(contract.openapi);
    } catch (error) {
      return [
        {
          id: "contract.openapi",
          status: "fail",
          message: `cannot load OpenAPI document: ${(error as Error).message}`,
        },
      ];
    }
  }

  const derived = doc ? deriveOpenApiCases(doc, contract.cases) : [];
  const cases: ContractCase[] = [...contract.cases, ...derived];
  if (cases.length === 0) {
    checks.push({
      id: "contract",
      status: "skip",
      message: "no contract cases configured",
    });
    return checks;
  }

  for (const contractCase of cases) {
    const checkId = `contract.${contractCase.name}`;
    const baseUrl = options.baseUrl ?? target.baseUrl;
    const url = new URL(contractCase.path, `${baseUrl}/`).toString();
    const headers: Record<string, string> = { "user-agent": "assay-contract/0.1", ...contractCase.headers };
    let body: string | undefined;
    if (contractCase.jsonBody !== undefined) {
      body = JSON.stringify(contractCase.jsonBody);
      headers["content-type"] = headers["content-type"] ?? "application/json";
    }

    let response: Response;
    const started = performance.now();
    try {
      const outcome = await withRetry(
        async () => {
          return fetchImpl(url, {
            method: contractCase.method,
            headers,
            body,
            redirect: "follow",
            signal: AbortSignal.timeout(options.timeoutMs),
          });
        },
        {
          retries: options.retries,
          delayMs: options.retryDelayMs,
          shouldRetry: (error) =>
            error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "TypeError" || error.name === "AbortError"),
        },
      );
      response = outcome.value;
    } catch (error) {
      checks.push({
        id: checkId,
        status: "fail",
        message: `request failed: ${(error as Error).message}`,
        details: { method: contractCase.method, url },
      });
      continue;
    }
    const durationMs = Math.round(performance.now() - started);
    const text = await response.text();
    const expectedStatus = contractCase.expectStatus ?? 200;
    const statusOk = response.status === expectedStatus;

    checks.push({
      id: checkId,
      status: statusOk ? "pass" : "fail",
      message: statusOk
        ? `${contractCase.method} ${contractCase.path} -> ${response.status} in ${durationMs}ms`
        : `${contractCase.method} ${contractCase.path} -> ${response.status}, expected ${expectedStatus}`,
      details: {
        method: contractCase.method,
        url,
        expectedStatus,
        actualStatus: response.status,
        durationMs,
        fromOpenApi: "fromOpenApi" in contractCase,
        bodyPreview: text.slice(0, 500),
      },
    });
    if (!statusOk) continue;

    if (doc) {
      const pathItem = (doc.paths?.[contractCase.path] ?? {}) as JsonObject;
      const operation = pathItem[contractCase.method.toLowerCase()] as JsonObject | undefined;
      const schema = operation ? responseSchema(doc, operation, response.status) : undefined;
      if (schema !== undefined) {
        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("json")) {
          checks.push({
            id: `${checkId}.schema`,
            status: "fail",
            message: `expected JSON response for schema validation, received ${contentType || "no content-type"}`,
          });
        } else {
          let payload: unknown;
          try {
            payload = JSON.parse(text);
          } catch (error) {
            checks.push({
              id: `${checkId}.schema`,
              status: "fail",
              message: `response is not valid JSON: ${(error as Error).message}`,
            });
            payload = undefined;
          }
          if (payload !== undefined) {
            const errors = validateSchema(payload, schema, doc);
            checks.push({
              id: `${checkId}.schema`,
              status: errors.length === 0 ? "pass" : "fail",
              message:
                errors.length === 0
                  ? "response matches OpenAPI schema"
                  : `response violates OpenAPI schema (${errors.length} error${errors.length === 1 ? "" : "s"})`,
              details: errors.length ? { errors: errors.slice(0, 20) } : undefined,
            });
          }
        }
      }
    }

    for (const [index, assertion] of contractCase.assertions.entries()) {
      const id = `${checkId}.assertion${index + 1}`;
      if (assertion.type === "header") {
        const actual = response.headers.get(assertion.name);
        checks.push({
          id,
          status: actual === assertion.equals ? "pass" : "fail",
          message:
            actual === assertion.equals
              ? `header ${assertion.name} matches`
              : `header ${assertion.name}: expected "${assertion.equals}", received "${actual ?? "(absent)"}"`,
        });
        continue;
      }
      if (assertion.type === "bodyContains") {
        const present = text.includes(assertion.value);
        checks.push({
          id,
          status: present ? "pass" : "fail",
          message: present
            ? `body contains "${assertion.value}"`
            : `body does not contain "${assertion.value}"`,
        });
        continue;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        checks.push({ id, status: "fail", message: "response body is not valid JSON" });
        continue;
      }
      const pointer = resolvePointer(payload, assertion.pointer);
      if (!pointer.found) {
        checks.push({
          id,
          status: "fail",
          message: `JSON pointer ${assertion.pointer} not found`,
        });
        continue;
      }
      const equal = isDeepStrictEqual(pointer.value, assertion.equals);
      checks.push({
        id,
        status: equal ? "pass" : "fail",
        message: equal
          ? `JSON pointer ${assertion.pointer} matches`
          : `JSON pointer ${assertion.pointer}: expected ${JSON.stringify(assertion.equals)}, received ${JSON.stringify(pointer.value)}`,
      });
    }
  }

  if (doc && derived.length > 0) {
    checks.push({
      id: "contract.openapi",
      status: "pass",
      message: `OpenAPI document loaded; ${derived.length} operation${derived.length === 1 ? "" : "s"} derived`,
      details: { operations: derived.map((item) => `${item.method} ${item.path}`) },
    });
  }

  return checks;
}
