import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  escapeXml,
  isRunResult,
  readResultText,
  toJUnit,
  toMarkdown,
  writeReports,
} from "../src/report.ts";
import { summarize } from "../src/types.ts";
import { check, page, runResult, target } from "./helpers.ts";

describe("report formatting", () => {
  test("escapes XML special characters and control bytes", () => {
    expect(escapeXml(`<a href="x">'&'\u0001`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;",
    );
  });

  test("counts pass, fail and skip in the summary", () => {
    const result = runResult({
      targets: [
        target({
          pages: [
            page({ checks: [check("a", "pass"), check("b", "fail"), check("c", "skip")] }),
            page({ viewport: "mobile", checks: [check("a", "pass")] }),
          ],
        }),
      ],
    });
    expect(result.summary).toEqual({
      targets: 1,
      pages: 2,
      checks: 4,
      passed: 2,
      failed: 1,
      skipped: 1,
    });
  });

  test("emits JUnit with matching root counts and escaped bodies", () => {
    const result = runResult({
      targets: [
        target({
          pages: [
            page({ checks: [check("title", "pass")] }),
            page({
              path: "/broken",
              checks: [
                check("console", "fail", `console <error> & "quoted"`),
                check("vitals.lcp", "skip", "no entry"),
              ],
            }),
          ],
        }),
        target({
          name: "offline",
          status: "skip",
          pages: [],
          skippedReason: "optional target unreachable",
        }),
      ],
    });
    const xml = toJUnit(result);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(
      '<testsuites name="assay" tests="4" failures="1" errors="0" skipped="2"',
    );
    expect(xml).toContain('name="/broken [desktop] console"');
    expect(xml).toContain("console &lt;error&gt; &amp; &quot;quoted&quot;");
    expect(xml).toContain('<skipped message="optional target unreachable"/>');
    expect(xml.trim().endsWith("</testsuites>")).toBe(true);
    expect((xml.match(/<testcase /g) ?? []).length).toBe(4);
  });

  test("renders failures, skips, vitals and screenshots in Markdown", () => {
    const result = runResult({
      targets: [
        target({
          pages: [
            page({
              checks: [check("a11y", "fail", "2 accessibility violations")],
              vitals: { lcpMs: 1200, cls: 0.04 },
              screenshot: "screenshots/fixture/desktop/index.png",
            }),
          ],
        }),
      ],
    });
    const markdown = toMarkdown(result);
    expect(markdown).toContain("# Assay report: fixture");
    expect(markdown).toContain("**1 check: 0 passed, 1 failed, 0 skipped across 1 page and 1 target.**");
    expect(markdown).toContain("**fixture · / [desktop] · a11y**: 2 accessibility violations");
    expect(markdown).toContain("| fixture | / | desktop | 1200ms | 0.04 |");
    expect(markdown).toContain("screenshots/fixture/desktop/index.png");
    expect(markdown).toContain("## Skipped");
  });

  test("summarize tolerates empty targets", () => {
    expect(summarize([])).toEqual({
      targets: 0,
      pages: 0,
      checks: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
    });
  });

  test("writes JSON, JUnit and Markdown files", async () => {
    const directory = await mkdtemp(join(tmpdir(), "assay-report-"));
    const result = runResult();
    const paths = await writeReports(result, directory);
    const json = JSON.parse(await readFile(paths.json, "utf8"));
    expect(json.tool).toBe("assay");
    expect(await readFile(paths.junit, "utf8")).toContain("<testsuites");
    expect(await readFile(paths.markdown, "utf8")).toContain("# Assay report");
  });

  test("rejects files that are not assay results", async () => {
    expect(isRunResult({ tool: "other" })).toBe(false);
    expect(isRunResult({ ...runResult(), summary: { checks: 1 } })).toBe(false);
    expect(
      isRunResult({
        ...runResult(),
        targets: [{ name: "fixture", status: "pass", pages: "nope" }],
      }),
    ).toBe(false);
    expect(
      isRunResult({
        ...runResult(),
        targets: [{ name: "fixture", status: "pass", pages: [{ path: "/" }] }],
      }),
    ).toBe(false);
    await expect(readResultText("not json")).rejects.toThrow(/not valid JSON/);
    await expect(readResultText('{"tool":"other"}')).rejects.toThrow(/not an assay result/);
    const valid = runResult();
    await expect(
      readResultText(JSON.stringify({ ...valid, summary: { ...valid.summary, failed: 4 } })),
    ).rejects.toThrow(/summary does not match/);
  });

  test("round-trips a serialized result", async () => {
    const result = runResult();
    const parsed = await readResultText(JSON.stringify(result));
    expect(parsed.summary).toEqual(result.summary);
    expect(parsed.targets[0]!.pages[0]!.checks[0]!.id).toBe("title");
  });
});
