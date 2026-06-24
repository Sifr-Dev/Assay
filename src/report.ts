import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { summarize, type RunResult, type Status } from "./types.ts";

export function escapeXml(value: string): string {
  return value
    // oxlint-disable-next-line eslint/no-control-regex -- XML 1.0 forbids most control characters.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function countTargetCases(result: RunResult): number {
  let tests = 0;
  for (const target of result.targets) {
    tests += target.pages.reduce((total, page) => total + page.checks.length, 0);
    if (target.pages.length === 0) tests += 1;
  }
  return tests;
}

function targetOutcomeTest(target: RunResult["targets"][number]): string {
  const status = target.status;
  const attrs = `name="${escapeXml(`${target.name} (target)`)}" classname="${escapeXml(target.name)}" time="${(target.durationMs / 1000).toFixed(3)}"`;
  if (status === "skip") {
    return `    <testcase ${attrs}><skipped message="${escapeXml(target.skippedReason ?? "skipped")}"/></testcase>`;
  }
  if (status === "fail") {
    return `    <testcase ${attrs}><failure message="${escapeXml(target.error ?? "target failed")}"/></testcase>`;
  }
  return `    <testcase ${attrs}/>`;
}

export function toJUnit(result: RunResult): string {
  const tests = countTargetCases(result);
  let failures = 0;
  let skipped = 0;
  for (const target of result.targets) {
    for (const page of target.pages) {
      for (const check of page.checks) {
        if (check.status === "fail") failures += 1;
        if (check.status === "skip") skipped += 1;
      }
    }
    if (target.pages.length === 0 && target.status === "fail") failures += 1;
    if (target.pages.length === 0 && target.status === "skip") skipped += 1;
  }
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="assay" tests="${tests}" failures="${failures}" errors="0" skipped="${skipped}" time="${(result.durationMs / 1000).toFixed(3)}" timestamp="${escapeXml(result.startedAt)}">`,
  ];

  for (const target of result.targets) {
    const targetTests = target.pages.reduce((total, page) => total + page.checks.length, 0) + (target.pages.length === 0 ? 1 : 0);
    const targetFailures = target.pages.reduce(
      (total, page) => total + page.checks.filter((check) => check.status === "fail").length,
      0,
    );
    const targetSkipped = target.pages.reduce(
      (total, page) => total + page.checks.filter((check) => check.status === "skip").length,
      0,
    );
    lines.push(
      `  <testsuite name="${escapeXml(target.name)}" tests="${targetTests}" failures="${targetFailures}" errors="0" skipped="${targetSkipped}" time="${(target.durationMs / 1000).toFixed(3)}">`,
    );
    if (target.pages.length === 0) {
      lines.push(targetOutcomeTest(target));
    } else {
      for (const page of target.pages) {
        for (const check of page.checks) {
          const name = `${page.path} [${page.viewport}] ${check.id}`;
          const attrs = `name="${escapeXml(name)}" classname="${escapeXml(target.name)}" time="${(page.durationMs / 1000).toFixed(3)}"`;
          if (check.status === "fail") {
            lines.push(
              `    <testcase ${attrs}><failure message="${escapeXml(check.message)}">${escapeXml(JSON.stringify(check.details ?? {}, null, 2))}</failure></testcase>`,
            );
          } else if (check.status === "skip") {
            lines.push(
              `    <testcase ${attrs}><skipped message="${escapeXml(check.message)}"/></testcase>`,
            );
          } else {
            lines.push(`    <testcase ${attrs}/>`);
          }
        }
      }
    }
    lines.push("  </testsuite>");
  }
  lines.push("</testsuites>", "");
  return lines.join("\n");
}

function statusCell(status: Status): string {
  if (status === "pass") return "pass";
  if (status === "fail") return "**fail**";
  return "skip";
}

export function toMarkdown(result: RunResult): string {
  const summary = result.summary;
  const checkWord = summary.checks === 1 ? "check" : "checks";
  const pageWord = summary.pages === 1 ? "page" : "pages";
  const targetWord = summary.targets === 1 ? "target" : "targets";
  const lines: string[] = [
    `# Assay report: ${result.profile}`,
    "",
    `Command \`assay ${result.command}\`, assay ${result.version}. Started ${result.startedAt}, duration ${(result.durationMs / 1000).toFixed(2)}s.`,
    "",
    `**${summary.checks} ${checkWord}: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped across ${summary.pages} ${pageWord} and ${summary.targets} ${targetWord}.**`,
    "",
    "| Target | Status | Pages | Failed checks | Skipped checks | Duration |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
  ];

  for (const target of result.targets) {
    const checks = target.pages.flatMap((page) => page.checks);
    lines.push(
      `| ${target.name} | ${statusCell(target.status)} | ${target.pages.length} | ${checks.filter((check) => check.status === "fail").length} | ${checks.filter((check) => check.status === "skip").length} | ${(target.durationMs / 1000).toFixed(2)}s |`,
    );
  }

  const failed = result.targets.flatMap((target) =>
    target.pages.flatMap((page) =>
      page.checks
        .filter((check) => check.status === "fail")
        .map((check) => ({ target: target.name, page, check })),
    ),
  );
  lines.push("", "## Failures", "");
  if (failed.length === 0) {
    lines.push("None.");
  } else {
    for (const { target, page, check } of failed) {
      lines.push(
        `- **${target} · ${page.path} [${page.viewport}] · ${check.id}**: ${check.message}`,
      );
      if (check.details) {
        const detail = JSON.stringify(check.details);
        lines.push(`  \`${detail.length > 600 ? `${detail.slice(0, 600)}…` : detail}\``);
      }
    }
  }

  const skipped: Array<{
    target: string;
    page: { path: string; viewport: string } | null;
    message: string;
  }> = [];
  for (const target of result.targets) {
    const pageEntries = target.pages.flatMap((page) =>
      page.checks
        .filter((check) => check.status === "skip")
        .map((check) => ({
          target: target.name,
          page: { path: page.path, viewport: page.viewport },
          message: check.message,
        })),
    );
    skipped.push(...pageEntries);
    if (target.status === "skip" && target.pages.length === 0) {
      skipped.push({
        target: target.name,
        page: null,
        message: target.skippedReason ?? "skipped",
      });
    }
  }
  lines.push("", "## Skipped", "");
  if (skipped.length === 0) {
    lines.push("None.");
  } else {
    for (const entry of skipped) {
      const location = entry.page ? `${entry.page.path} [${entry.page.viewport}]` : "(target)";
      lines.push(`- **${entry.target} · ${location}**: ${entry.message}`);
    }
  }

  const vitals = result.targets.flatMap((target) =>
    target.pages
      .filter((page) => page.vitals)
      .map((page) => ({ target: target.name, page })),
  );
  if (vitals.length > 0) {
    lines.push("", "## Web vitals", "", "| Target | Page | Viewport | LCP | CLS |", "| --- | --- | --- | ---: | ---: |");
    for (const { target, page } of vitals) {
      lines.push(
        `| ${target} | ${page.path} | ${page.viewport} | ${page.vitals!.lcpMs === null ? "n/a" : `${page.vitals!.lcpMs}ms`} | ${page.vitals!.cls === null ? "n/a" : page.vitals!.cls} |`,
      );
    }
  }

  const screenshots = result.targets.flatMap((target) =>
    target.pages.filter((page) => page.screenshot).map((page) => ({ target: target.name, page })),
  );
  if (screenshots.length > 0) {
    lines.push("", "## Screenshots", "");
    for (const { target, page } of screenshots) {
      lines.push(`- ${target} ${page.path} [${page.viewport}]: \`${page.screenshot}\``);
    }
  }

  lines.push("", "## Raw data", "", "The full result is in `results.json`; JUnit XML is in `junit.xml`.", "");
  return lines.join("\n");
}

export interface ReportPaths {
  json: string;
  junit: string;
  markdown: string;
}

export async function writeReports(result: RunResult, directory: string): Promise<ReportPaths> {
  await mkdir(directory, { recursive: true });
  const paths: ReportPaths = {
    json: join(directory, "results.json"),
    junit: join(directory, "junit.xml"),
    markdown: join(directory, "report.md"),
  };
  await Promise.all([
    writeFile(paths.json, `${JSON.stringify(result, null, 2)}\n`, "utf8"),
    writeFile(paths.junit, toJUnit(result), "utf8"),
    writeFile(paths.markdown, toMarkdown(result), "utf8"),
  ]);
  return paths;
}

const STATUSES = new Set(["pass", "fail", "skip"]);

function isCount(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isSummary(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const summary = value as Record<string, unknown>;
  return ["targets", "pages", "checks", "passed", "failed", "skipped"].every((key) =>
    isCount(summary[key]),
  );
}

function isCheckResult(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const check = value as Record<string, unknown>;
  return (
    typeof check.id === "string" &&
    typeof check.message === "string" &&
    typeof check.status === "string" &&
    STATUSES.has(check.status)
  );
}

function isPageResult(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const page = value as Record<string, unknown>;
  return (
    typeof page.path === "string" &&
    typeof page.url === "string" &&
    typeof page.viewport === "string" &&
    typeof page.status === "string" &&
    STATUSES.has(page.status) &&
    isCount(page.durationMs) &&
    Array.isArray(page.checks) &&
    page.checks.every(isCheckResult)
  );
}

function isTargetResult(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const target = value as Record<string, unknown>;
  return (
    typeof target.name === "string" &&
    typeof target.baseUrl === "string" &&
    typeof target.status === "string" &&
    STATUSES.has(target.status) &&
    isCount(target.durationMs) &&
    Array.isArray(target.pages) &&
    target.pages.every(isPageResult)
  );
}

export function isRunResult(value: unknown): value is RunResult {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<RunResult>;
  return (
    candidate.tool === "assay" &&
    typeof candidate.version === "string" &&
    typeof candidate.profile === "string" &&
    typeof candidate.command === "string" &&
    typeof candidate.startedAt === "string" &&
    typeof candidate.finishedAt === "string" &&
    isCount(candidate.durationMs) &&
    isSummary(candidate.summary) &&
    Array.isArray(candidate.targets) &&
    candidate.targets.every(isTargetResult)
  );
}

export async function readResultText(text: string): Promise<RunResult> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`result file is not valid JSON: ${(error as Error).message}`);
  }
  if (!isRunResult(value)) throw new Error("result file is not an assay result");
  if (!isDeepStrictEqual(value.summary, summarize(value.targets))) {
    throw new Error("result summary does not match its targets");
  }
  return value;
}
