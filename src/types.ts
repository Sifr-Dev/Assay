export const CHECK_IDS = [
  "title",
  "landmarks",
  "console",
  "overflow",
  "a11y",
  "links",
  "vitals",
  "screenshot",
] as const;

export type CheckId = (typeof CHECK_IDS)[number];

export type Status = "pass" | "fail" | "skip";

export interface CheckFlags {
  title: boolean;
  landmarks: boolean;
  console: boolean;
  overflow: boolean;
  a11y: boolean;
  links: boolean;
  vitals: boolean;
  screenshot: boolean;
}

export interface Viewport {
  name: string;
  width: number;
  height: number;
}

export interface Budgets {
  lcpMs?: number;
  cls?: number;
}

export interface Vitals {
  lcpMs: number | null;
  cls: number | null;
}

export interface CheckResult {
  id: string;
  status: Status;
  message: string;
  details?: Record<string, unknown>;
}

export interface LinkResult {
  url: string;
  status: number | null;
  ok: boolean;
  error?: string;
}

export interface PageResult {
  target: string;
  path: string;
  url: string;
  viewport: string;
  status: Status;
  durationMs: number;
  checks: CheckResult[];
  vitals?: Vitals;
  links?: LinkResult[];
  screenshot?: string;
  error?: string;
}

export interface TargetResult {
  name: string;
  baseUrl: string;
  status: Status;
  durationMs: number;
  pages: PageResult[];
  error?: string;
  skippedReason?: string;
}

export interface Summary {
  targets: number;
  pages: number;
  checks: number;
  passed: number;
  failed: number;
  skipped: number;
}

export interface RunResult {
  tool: "assay";
  version: string;
  profile: string;
  command: "run" | "a11y" | "links" | "contract";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  summary: Summary;
  targets: TargetResult[];
}

export function emptySummary(): Summary {
  return { targets: 0, pages: 0, checks: 0, passed: 0, failed: 0, skipped: 0 };
}

export function summarize(targets: TargetResult[]): Summary {
  const summary = emptySummary();
  summary.targets = targets.length;
  for (const target of targets) {
    summary.pages += target.pages.length;
    for (const page of target.pages) {
      for (const check of page.checks) {
        summary.checks += 1;
        if (check.status === "pass") summary.passed += 1;
        if (check.status === "fail") summary.failed += 1;
        if (check.status === "skip") summary.skipped += 1;
      }
    }
  }
  return summary;
}

export function pageStatus(checks: CheckResult[]): Status {
  if (checks.some((c) => c.status === "fail")) return "fail";
  if (checks.every((c) => c.status === "skip")) return "skip";
  return "pass";
}

export function worstStatus(statuses: Status[]): Status {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("pass")) return "pass";
  return "skip";
}
