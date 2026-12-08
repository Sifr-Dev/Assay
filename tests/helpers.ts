import { resolve } from "node:path";
import type { RunResult, TargetResult, PageResult, CheckResult } from "../src/types.ts";
import { summarize } from "../src/types.ts";

export const PROJECT_ROOT = resolve(import.meta.dir, "..");
export const FIXTURE_ROOT = resolve(PROJECT_ROOT, "fixtures/site");
export const OPENAPI_PATH = resolve(PROJECT_ROOT, "fixtures/openapi.json");

export function check(
  id: string,
  status: CheckResult["status"],
  message = `${id} ${status}`,
): CheckResult {
  return { id, status, message };
}

export function page(overrides: Partial<PageResult> = {}): PageResult {
  return {
    target: "fixture",
    path: "/",
    url: "http://127.0.0.1:4173/",
    viewport: "desktop",
    status: "pass",
    durationMs: 12,
    checks: [check("title", "pass")],
    ...overrides,
  };
}

export function target(overrides: Partial<TargetResult> = {}): TargetResult {
  return {
    name: "fixture",
    baseUrl: "http://127.0.0.1:4173",
    status: "pass",
    durationMs: 100,
    pages: [page()],
    ...overrides,
  };
}

export function runResult(overrides: Partial<RunResult> = {}): RunResult {
  const targets = overrides.targets ?? [target()];
  return {
    tool: "assay",
    version: "0.1.0",
    profile: "fixture",
    command: "run",
    startedAt: "2025-01-06T00:00:00.000Z",
    finishedAt: "2025-01-06T00:00:01.000Z",
    durationMs: 1000,
    summary: summarize(targets),
    targets,
    ...overrides,
  };
}

export function validConfig(): Record<string, unknown> {
  return {
    version: 1,
    targets: [
      {
        name: "fixture",
        baseUrl: "http://127.0.0.1:4173",
        paths: ["/"],
      },
    ],
    profiles: {
      fixture: { targets: ["fixture"] },
    },
  };
}

