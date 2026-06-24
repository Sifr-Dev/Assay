import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { displayPath, hasFailure, main } from "../src/cli.ts";
import type { RunResult } from "../src/types.ts";
import { check, page, runResult, target } from "./helpers.ts";

const spies: Array<{ mockRestore: () => void }> = [];

function quiet(): void {
  spies.push(spyOn(console, "log").mockImplementation(() => undefined));
  spies.push(spyOn(console, "error").mockImplementation(() => undefined));
}

afterEach(() => {
  while (spies.length > 0) spies.pop()!.mockRestore();
});

async function writeResultFile(result: RunResult): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "assay-cli-"));
  const path = join(directory, "results.json");
  await Bun.write(path, JSON.stringify(result));
  return path;
}

describe("CLI exit codes", () => {
  test("help and version exit 0", async () => {
    quiet();
    expect(await main(["--help"])).toBe(0);
    expect(await main(["--version"])).toBe(0);
  });

  test("usage and config errors exit 2", async () => {
    quiet();
    expect(await main(["deploy"])).toBe(2);
    expect(await main(["run", "--watch"])).toBe(2);
    expect(
      await main([
        "run",
        "--config",
        resolve(import.meta.dir, "..", "assay.config.json"),
        "--profile",
        "nope",
      ]),
    ).toBe(2);
    expect(await main(["report", "--input", "/nonexistent/results.json"])).toBe(2);
  });

  test("report exits 1 when the saved run failed and 0 when it passed", async () => {
    quiet();
    const passing = await writeResultFile(runResult());
    expect(await main(["report", "--input", passing])).toBe(0);

    const failing = await writeResultFile(
      runResult({
        targets: [
          target({
            status: "fail",
            pages: [page({ checks: [check("title", "fail", "page title is empty")] })],
          }),
        ],
      }),
    );
    expect(await main(["report", "--input", failing])).toBe(1);
  });

  test("report exits 1 when a target failed without a failing check", async () => {
    quiet();
    const path = await writeResultFile(
      runResult({ targets: [target({ status: "fail", pages: [], error: "server did not start" })] }),
    );
    expect(await main(["report", "--input", path])).toBe(1);
  });
});

describe("CLI result helpers", () => {
  test("detects check and target failures", () => {
    expect(hasFailure(runResult())).toBe(false);
    expect(
      hasFailure(
        runResult({ targets: [target({ pages: [page({ checks: [check("title", "fail")] })] })] }),
      ),
    ).toBe(true);
    expect(hasFailure(runResult({ targets: [target({ status: "fail" })] }))).toBe(true);
  });

  test("shows report paths relative to the working directory when possible", () => {
    expect(displayPath(resolve("reports", "junit.xml"))).toBe("reports/junit.xml");
    expect(displayPath("/elsewhere/reports/junit.xml")).toBe("/elsewhere/reports/junit.xml");
  });
});
