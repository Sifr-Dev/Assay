import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright";
import type { CheckResult } from "../types.ts";

const require = createRequire(import.meta.url);
let cachedSource: string | undefined;

export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

function axeSource(): string {
  if (!cachedSource) {
    const path = require.resolve("axe-core/axe.min.js");
    cachedSource = readFileSync(path, "utf8");
  }
  return cachedSource;
}

interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: Array<{ target: string[]; failureSummary?: string }>;
}

interface AxeResult {
  violations: AxeViolation[];
  incomplete: Array<{ id: string; impact: string | null; nodes: unknown[] }>;
  passes: Array<{ id: string }>;
}

export interface A11ySummary {
  violations: Array<{
    id: string;
    impact: string | null;
    help: string;
    helpUrl: string;
    nodes: number;
    targets: string[][];
  }>;
  incomplete: Array<{ id: string; impact: string | null; nodes: number }>;
  passes: number;
}

export async function runAxe(page: Page): Promise<A11ySummary> {
  await page.addScriptTag({ content: axeSource() });
  const result = (await page.evaluate(async (tags) => {
    const axe = (window as unknown as { axe: { run: (context: Document, options: unknown) => Promise<AxeResult> } }).axe;
    if (!axe) throw new Error("axe-core did not install on window");
    return axe.run(document, {
      runOnly: { type: "tag", values: tags },
      resultTypes: ["violations", "incomplete", "passes"],
    });
  }, AXE_TAGS)) as AxeResult;

  return {
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      helpUrl: violation.helpUrl,
      nodes: violation.nodes.length,
      targets: violation.nodes.slice(0, 10).map((node) => node.target),
    })),
    incomplete: result.incomplete.map((item) => ({
      id: item.id,
      impact: item.impact,
      nodes: item.nodes.length,
    })),
    passes: result.passes.length,
  };
}

export async function checkA11y(page: Page): Promise<CheckResult> {
  let summary: A11ySummary;
  try {
    summary = await runAxe(page);
  } catch (error) {
    return {
      id: "a11y",
      status: "fail",
      message: `axe-core failed to run: ${(error as Error).message}`,
    };
  }
  if (summary.violations.length > 0) {
    const nodeCount = summary.violations.reduce((total, violation) => total + violation.nodes, 0);
    return {
      id: "a11y",
      status: "fail",
      message: `${summary.violations.length} accessibility violation${
        summary.violations.length === 1 ? "" : "s"
      } across ${nodeCount} node${nodeCount === 1 ? "" : "s"}`,
      details: { ...summary, tags: AXE_TAGS },
    };
  }
  return {
    id: "a11y",
    status: "pass",
    message: `${summary.passes} axe rules passed (${AXE_TAGS.join(", ")})`,
    details: { ...summary, tags: AXE_TAGS },
  };
}
