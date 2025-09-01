import { describe, expect, test } from "bun:test";
import {
  ConfigError,
  configSchema,
  loadConfig,
  parseConfig,
  resolveProfile,
  selectProfile,
} from "../src/config.ts";
import { FIXTURE_ROOT, PROJECT_ROOT, validConfig } from "./helpers.ts";

describe("config parsing", () => {
  test("applies documented defaults", () => {
    const config = parseConfig(validConfig());
    expect(config.defaults.retries).toBe(1);
    expect(config.defaults.timeoutMs).toBe(30_000);
    expect(config.defaults.retryDelayMs).toBe(500);
    expect(config.defaults.viewports.map((viewport) => viewport.name)).toEqual([
      "desktop",
      "mobile",
    ]);
    expect(config.defaults.checks.a11y).toBe(true);
    expect(config.defaults.budgets).toEqual({ lcpMs: 2500, cls: 0.1 });
    expect(config.defaults.reportDir).toBe(".assay");
    expect(config.targets[0]!.paths).toEqual(["/"]);
    expect(config.targets[0]!.optional).toBe(false);
  });

  test("rejects unknown fields and reports the path", () => {
    const raw = validConfig();
    (raw.targets as Array<Record<string, unknown>>)[0]!.retires = 2;
    let error: unknown;
    try {
      parseConfig(raw);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).issues.join("\n")).toContain("targets.0");
  });

  test("rejects paths that do not start with a slash", () => {
    const raw = validConfig();
    (raw.targets as Array<Record<string, unknown>>)[0]!.paths = ["about.html"];
    expect(() => parseConfig(raw)).toThrow(/path must start with/);
  });

  test("rejects invalid base URLs and duplicate target names", () => {
    const badUrl = validConfig();
    (badUrl.targets as Array<Record<string, unknown>>)[0]!.baseUrl = "not-a-url";
    expect(() => parseConfig(badUrl)).toThrow(/invalid assay config/);

    const duplicate = validConfig();
    const first = (duplicate.targets as Array<Record<string, unknown>>)[0]!;
    duplicate.targets = [first, { ...first }];
    expect(() => parseConfig(duplicate)).toThrow(/duplicate target name/);
  });

  test("rejects profiles that reference unknown targets", () => {
    const raw = validConfig();
    raw.profiles = { fixture: { targets: ["missing"] } };
    expect(() => parseConfig(raw)).toThrow(/unknown target "missing"/);
  });

  test("rejects a serve port that disagrees with the base URL", () => {
    const raw = validConfig();
    (raw.targets as Array<Record<string, unknown>>)[0]!.serve = {
      root: "./fixtures/site",
      port: 5000,
    };
    expect(() => parseConfig(raw)).toThrow(/does not match baseUrl port/);
  });

  test("rejects duplicate viewport names inside a profile", () => {
    const raw = validConfig();
    raw.profiles = {
      fixture: {
        targets: ["fixture"],
        viewports: [
          { name: "desktop", width: 1280, height: 800 },
          { name: "desktop", width: 390, height: 844 },
        ],
      },
    };
    expect(() => parseConfig(raw)).toThrow(/duplicate viewport name/);
  });

  test("selects the only profile and requires an explicit choice otherwise", () => {
    const single = parseConfig(validConfig());
    expect(selectProfile(single)).toBe("fixture");

    const multiple = validConfig();
    multiple.profiles = {
      fixture: { targets: ["fixture"] },
      live: { targets: ["fixture"] },
    };
    const config = parseConfig(multiple);
    expect(() => selectProfile(config)).toThrow(/multiple profiles/);
    expect(selectProfile(config, "live")).toBe("live");
    expect(() => selectProfile(config, "nope")).toThrow(/unknown profile/);
  });

  test("merges defaults, profile and target overrides in order", () => {
    const raw = validConfig();
    raw.profiles = {
      fixture: {
        targets: ["fixture"],
        retries: 3,
        timeoutMs: 45_000,
        budgets: { lcpMs: 4000 },
        viewports: [{ name: "tablet", width: 820, height: 1180 }],
        checks: { a11y: false },
      },
    };
    (raw.targets as Array<Record<string, unknown>>)[0] = {
      ...(raw.targets as Array<Record<string, unknown>>)[0],
      viewports: [{ name: "phone", width: 360, height: 740 }],
      budgets: { cls: 0.05 },
      checks: { screenshot: false },
      timeoutMs: 20_000,
      requiredLandmarks: ["main", "nav"],
      serve: { root: "./fixtures/site", port: 0 },
    };
    const config = parseConfig(raw);
    const resolved = resolveProfile(config, "fixture", "/work/config");
    const item = resolved.targets[0]!;
    expect(item.retries).toBe(3);
    expect(item.timeoutMs).toBe(20_000);
    expect(item.viewports.map((viewport) => viewport.name)).toEqual(["phone"]);
    expect(item.budgets).toEqual({ lcpMs: 4000, cls: 0.05 });
    expect(item.checks.a11y).toBe(false);
    expect(item.checks.screenshot).toBe(false);
    expect(item.checks.title).toBe(true);
    expect(item.requiredLandmarks).toEqual(["main", "nav"]);
    expect(item.serve?.root).toBe("/work/config/fixtures/site");
  });

  test("loadConfig rejects missing files and invalid JSON", async () => {
    expect(() => loadConfig("/nonexistent/assay.config.json")).toThrow(/cannot read config/);
    const path = "/tmp/assay-invalid-config.json";
    await Bun.write(path, "{ not json");
    expect(() => loadConfig(path)).toThrow(/not valid JSON/);
  });

  test("schema accepts the checked-in config", () => {
    const { config } = loadConfig(`${PROJECT_ROOT}/assay.config.json`);
    expect(config.version).toBe(1);
    expect(Object.keys(config.profiles)).toEqual(["fixture", "live", "broken"]);
    expect(config.targets.map((target) => target.name)).toContain("fixture-broken");
    expect(config.targets[0]!.serve?.root).toBe("./fixtures/site");
    expect(FIXTURE_ROOT.endsWith("/fixtures/site")).toBe(true);
  });
});

test("config schema is exported for programmatic validation", () => {
  expect(configSchema.safeParse({ version: 1, targets: [] }).success).toBe(false);
});
