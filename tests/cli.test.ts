import { describe, expect, test } from "bun:test";
import { ConfigError } from "../src/config.ts";
import { HELP, parseArgs } from "../src/cli.ts";

describe("CLI argument parsing", () => {
  test("defaults to help with no arguments", () => {
    expect(parseArgs([]).command).toBe("help");
  });

  test("parses every check command and shared flags", () => {
    for (const command of ["run", "a11y", "links", "contract"] as const) {
      const options = parseArgs([
        command,
        "--config",
        "custom.json",
        "--profile",
        "live",
        "--out",
        "out",
        "--verbose",
      ]);
      expect(options.command).toBe(command);
      expect(options.configPath).toBe("custom.json");
      expect(options.profile).toBe("live");
      expect(options.out).toBe("out");
      expect(options.verbose).toBe(true);
    }
  });

  test("gives the report command a default input", () => {
    const options = parseArgs(["report", "--out", "rendered"]);
    expect(options.command).toBe("report");
    expect(options.input).toBe(".assay/results.json");
    expect(options.out).toBe("rendered");
  });

  test("recognizes help and version before other arguments", () => {
    expect(parseArgs(["--help"]).command).toBe("help");
    expect(parseArgs(["--version"]).command).toBe("version");
    expect(parseArgs(["-v"]).command).toBe("version");
    expect(HELP).toContain("assay run");
  });

  test("rejects unknown commands, options and missing values", () => {
    expect(() => parseArgs(["deploy"])).toThrow(ConfigError);
    expect(() => parseArgs(["run", "--watch"])).toThrow(/unknown option/);
    expect(() => parseArgs(["run", "--config"])).toThrow(/requires a value/);
    expect(() => parseArgs(["run", "extra"])).toThrow(/unexpected arguments/);
  });
});
