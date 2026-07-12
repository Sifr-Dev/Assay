import { describe, expect, test } from "bun:test";
import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseConfig, resolveProfile } from "../src/config.ts";
import { executeProfile } from "../src/runner.ts";
import type { RunResult } from "../src/types.ts";
import { FIXTURE_ROOT, PROJECT_ROOT } from "./helpers.ts";

async function fixtureProfile(
  overrides: {
    paths?: string[];
    optional?: boolean;
    baseUrl?: string;
    serve?: boolean;
    commandProfile?: Record<string, unknown>;
  } = {},
) {
  const raw = {
    version: 1,
    defaults: {
      retries: 0,
      timeoutMs: 20_000,
      viewports: [{ name: "desktop", width: 1280, height: 800 }],
      reportDir: ".assay",
    },
    targets: [
      {
        name: "fixture",
        baseUrl: overrides.baseUrl ?? "http://127.0.0.1:4173",
        paths: overrides.paths ?? ["/", "/about.html", "/docs.html"],
        optional: overrides.optional ?? false,
        ...(overrides.serve === false
          ? {}
          : { serve: { root: resolve(FIXTURE_ROOT), port: 0 } }),
      },
    ],
    profiles: {
      fixture: { targets: ["fixture"], ...overrides.commandProfile },
    },
  };
  const config = parseConfig(raw);
  const profile = resolveProfile(config, "fixture", PROJECT_ROOT);
  const reportDir = await mkdtemp(join(tmpdir(), "assay-run-"));
  return { profile, reportDir };
}

function checksOf(result: RunResult) {
  return result.targets.flatMap((target) =>
    target.pages.flatMap((page) => page.checks.map((check) => ({ page, check }))),
  );
}

describe("fixture browser runner", () => {
  test(
    "passes every check on the clean static fixture and writes screenshots",
    async () => {
      const { profile, reportDir } = await fixtureProfile();
      const result = await executeProfile({
        profile,
        command: "run",
        version: "test",
        reportDir,
      });

      expect(result.targets).toHaveLength(1);
      expect(result.targets[0]!.status).toBe("pass");
      expect(result.targets[0]!.pages).toHaveLength(3);
      expect(result.summary.failed).toBe(0);
      expect(result.summary.pages).toBe(3);

      const ids = checksOf(result).map(({ check }) => check.id);
      for (const id of [
        "title",
        "landmarks",
        "console",
        "overflow",
        "a11y",
        "links",
        "vitals.lcp",
        "vitals.cls",
        "screenshot",
      ]) {
        expect(ids).toContain(id);
      }

      const links = checksOf(result).find(({ check }) => check.id === "links")!;
      expect(links.check.message).toContain("internal link");

      const vitals = result.targets[0]!.pages[0]!.vitals!;
      expect(typeof vitals.lcpMs).toBe("number");
      expect(vitals.lcpMs!).toBeGreaterThan(0);
      expect(vitals.lcpMs!).toBeLessThan(2500);
      expect(vitals.cls).toBe(0);

      for (const page of result.targets[0]!.pages) {
        expect(page.screenshot).toStartWith("screenshots/fixture/desktop/");
        const info = await stat(join(reportDir, page.screenshot!));
        expect(info.isFile()).toBe(true);
        expect(info.size).toBeGreaterThan(1000);
      }
    },
    120_000,
  );

  test(
    "detects landmarks, console errors, overflow, accessibility and broken links on the broken fixture",
    async () => {
      const { profile, reportDir } = await fixtureProfile({ paths: ["/broken.html"] });
      const result = await executeProfile({
        profile,
        command: "run",
        version: "test",
        reportDir,
      });
      const targetResult = result.targets[0]!;
      expect(targetResult.status).toBe("fail");
      const failures = checksOf(result)
        .filter(({ check }) => check.status === "fail")
        .map(({ check }) => check.id);
      expect(failures).toContain("landmarks");
      expect(failures).toContain("console");
      expect(failures).toContain("overflow");
      expect(failures).toContain("a11y");
      expect(failures).toContain("links");

      const a11y = checksOf(result).find(({ check }) => check.id === "a11y")!.check;
      const violations = (a11y.details?.violations as unknown[] | undefined) ?? [];
      expect(violations.length).toBeGreaterThan(0);

      const overflow = checksOf(result).find(({ check }) => check.id === "overflow")!.check;
      expect(overflow.message).toContain("horizontal overflow");

      const links = checksOf(result).find(({ check }) => check.id === "links")!.check;
      expect(links.message).toContain("broken internal link");
      expect(links.details?.internal).toBe(1);
      expect(result.summary.failed).toBeGreaterThanOrEqual(5);
    },
    120_000,
  );

  test(
    "a11y command runs only axe checks",
    async () => {
      const { profile, reportDir } = await fixtureProfile({ paths: ["/"] });
      const result = await executeProfile({
        profile,
        command: "a11y",
        version: "test",
        reportDir,
      });
      const page = result.targets[0]!.pages[0]!;
      expect(page.checks.map((check) => check.id)).toEqual(["a11y"]);
      expect(page.checks[0]!.status).toBe("pass");
    },
    120_000,
  );

  test(
    "links command crawls the fixture and reports reachable pages",
    async () => {
      const { profile, reportDir } = await fixtureProfile();
      const result = await executeProfile({
        profile,
        command: "links",
        version: "test",
        reportDir,
      });
      const check = result.targets[0]!.pages[0]!.checks[0]!;
      expect(check.id).toBe("links");
      expect(check.status).toBe("pass");
      const crawled = check.details?.crawled as Array<{ url: string; status: number }>;
      expect(crawled.length).toBeGreaterThanOrEqual(3);
      expect(crawled.every((page) => page.status === 200)).toBe(true);
      expect(crawled.some((page) => page.url.includes("/about.html"))).toBe(true);
    },
    120_000,
  );

  test("skips an optional target that is unreachable", async () => {
    const { profile, reportDir } = await fixtureProfile({
      optional: true,
      serve: false,
      baseUrl: "http://127.0.0.1:1",
    });
    const result = await executeProfile({
      profile,
      command: "links",
      version: "test",
      reportDir,
    });
    const target = result.targets[0]!;
    expect(target.status).toBe("skip");
    expect(target.skippedReason).toContain("optional target unreachable");
    expect(target.pages).toHaveLength(0);
    expect(result.summary.checks).toBe(0);
  });
});
