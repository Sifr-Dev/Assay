import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import type { ResolvedProfile, ResolvedTarget } from "./config.ts";
import { checkA11y } from "./checks/a11y.ts";
import { runContract } from "./checks/contract.ts";
import { checkPageLinks, crawlLinks } from "./checks/links.ts";
import {
  VITALS_INIT_SCRIPT,
  checkConsoleErrors,
  checkLandmarks,
  checkOverflow,
  checkTitle,
  checkVitals,
  collectConsole,
  readVitals,
} from "./checks/page.ts";
import { withRetry } from "./retry.ts";
import { startStaticServer, type StaticServer } from "./server.ts";
import {
  emptySummary,
  pageStatus,
  summarize,
  worstStatus,
  type CheckFlags,
  type CheckResult,
  type PageResult,
  type RunResult,
  type Status,
  type TargetResult,
} from "./types.ts";

export type Command = "run" | "a11y" | "links" | "contract";

export interface ProgressEvent {
  type: "target-start" | "target-end" | "page-start" | "page-end" | "retry" | "info";
  target?: string;
  path?: string;
  viewport?: string;
  message?: string;
  status?: Status;
}

export interface ExecuteOptions {
  profile: ResolvedProfile;
  command: Command;
  version: string;
  reportDir?: string;
  headless?: boolean;
  onProgress?: (event: ProgressEvent) => void;
}

function onlyA11y(checks: CheckFlags): CheckFlags {
  return {
    title: false,
    landmarks: false,
    console: false,
    overflow: false,
    a11y: checks.a11y,
    links: false,
    vitals: false,
    screenshot: false,
  };
}

function effectiveChecks(target: ResolvedTarget, command: Command): CheckFlags {
  if (command === "a11y") return onlyA11y(target.checks);
  if (command === "run") return target.checks;
  return {
    title: false,
    landmarks: false,
    console: false,
    overflow: false,
    a11y: false,
    links: false,
    vitals: false,
    screenshot: false,
  };
}

function slugPath(path: string): string {
  const cleaned = path.replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_");
  return cleaned || "index";
}

async function withTargetServer<T>(
  target: ResolvedTarget,
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> {
  if (!target.serve) return fn(target.baseUrl);
  const server: StaticServer = await startStaticServer({
    root: target.serve.root,
    port: target.serve.port,
    routes: target.serve.routes,
  });
  try {
    const base = new URL(target.baseUrl);
    if (target.serve.port === 0) {
      const actual = new URL(server.url);
      base.protocol = actual.protocol;
      base.hostname = actual.hostname;
      base.port = actual.port;
    }
    return await fn(base.toString().replace(/\/$/, ""));
  } finally {
    await server.stop();
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.split("\n")[0]?.trim();
    return message || error.name;
  }
  return String(error);
}

async function safeCheck(
  id: string,
  fn: () => Promise<CheckResult | CheckResult[]>,
): Promise<CheckResult[]> {
  try {
    const result = await fn();
    return Array.isArray(result) ? result : [result];
  } catch (error) {
    return [{ id, status: "fail", message: `check crashed: ${describeError(error)}` }];
  }
}

async function preflight(
  baseUrl: string,
  target: ResolvedTarget,
  retryDelayMs: number,
): Promise<{ reachable: boolean; error?: string }> {
  try {
    const response = await withRetry(
      async () => {
        const res = await fetch(baseUrl, {
          method: "GET",
          redirect: "follow",
          signal: AbortSignal.timeout(target.timeoutMs),
          headers: { "user-agent": "assay-preflight/0.1" },
        });
        await res.body?.cancel();
        return res;
      },
      {
        retries: target.retries,
        delayMs: retryDelayMs,
        shouldRetry: (error) =>
          error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "TypeError" || error.name === "AbortError"),
      },
    );
    if (response.value.status >= 500) {
      return { reachable: false, error: `preflight returned HTTP ${response.value.status}` };
    }
    return { reachable: true };
  } catch (error) {
    return { reachable: false, error: describeError(error) };
  }
}

async function runPage(
  browser: Browser,
  target: ResolvedTarget,
  baseUrl: string,
  path: string,
  viewport: { name: string; width: number; height: number },
  checks: CheckFlags,
  profile: ResolvedProfile,
  reportDir: string,
  options: ExecuteOptions,
): Promise<PageResult> {
  const started = performance.now();
  const url = new URL(path, `${baseUrl}/`).toString();
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    ignoreHTTPSErrors: true,
  });
  const page: Page = await context.newPage();
  const result: PageResult = {
    target: target.name,
    path,
    url,
    viewport: viewport.name,
    status: "fail",
    durationMs: 0,
    checks: [],
  };
  try {
    const collector = collectConsole(page);
    await page.addInitScript(VITALS_INIT_SCRIPT);
    options.onProgress?.({
      type: "page-start",
      target: target.name,
      path,
      viewport: viewport.name,
    });

    try {
      await withRetry(
        async () => {
          await page.goto(url, { waitUntil: "load", timeout: target.timeoutMs });
        },
        {
          retries: target.retries,
          delayMs: profile.retryDelayMs,
          shouldRetry: (error) =>
            error instanceof Error &&
            !/Invalid URL|Protocol error|net::ERR_ABORTED/i.test(error.message),
          onRetry: ({ attempt, error, delayMs }) => {
            options.onProgress?.({
              type: "retry",
              target: target.name,
              path,
              viewport: viewport.name,
              message: `navigation attempt ${attempt} failed (${describeError(error)}), retrying in ${delayMs}ms`,
            });
          },
        },
      );
    } catch (error) {
      result.checks.push({
        id: "navigation",
        status: "fail",
        message: `navigation failed: ${describeError(error)}`,
      });
      result.status = "fail";
      return result;
    }

    await page
      .waitForLoadState("networkidle", { timeout: Math.min(5_000, target.timeoutMs) })
      .catch(() => undefined);
    await page
      .evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      )
      .catch(() => undefined);
    await page.waitForTimeout(200);

    if (checks.title) {
      result.checks.push(...(await safeCheck("title", () => checkTitle(page, target.expectedTitle))));
    }
    if (checks.landmarks) {
      result.checks.push(
        ...(await safeCheck("landmarks", () => checkLandmarks(page, target.requiredLandmarks))),
      );
    }
    if (checks.console) {
      result.checks.push(...(await safeCheck("console", async () => checkConsoleErrors(collector))));
    }
    if (checks.overflow) {
      result.checks.push(...(await safeCheck("overflow", () => checkOverflow(page))));
    }
    if (checks.a11y) {
      result.checks.push(...(await safeCheck("a11y", () => checkA11y(page))));
    }
    if (checks.links) {
      const linkResult = await safeCheck("links", async () => {
        const { check, links } = await checkPageLinks(page, baseUrl, {
          timeoutMs: Math.min(15_000, target.timeoutMs),
        });
        result.links = links;
        return check;
      });
      result.checks.push(...linkResult);
    }
    if (checks.vitals) {
      const vitals = await readVitals(page);
      result.vitals = vitals ?? undefined;
      if (!vitals) {
        result.checks.push({
          id: "vitals",
          status: "skip",
          message: "page performance entries are unavailable",
        });
      } else {
        result.checks.push(...checkVitals(vitals, target.budgets));
      }
    }
    if (checks.screenshot) {
      result.checks.push(
        ...(await safeCheck("screenshot", async () => {
          const directory = join(reportDir, "screenshots", target.name, viewport.name);
          await mkdir(directory, { recursive: true });
          const relative = join("screenshots", target.name, viewport.name, `${slugPath(path)}.png`);
          await page.screenshot({ path: join(reportDir, relative), fullPage: true });
          result.screenshot = relative;
          return {
            id: "screenshot",
            status: "pass" as const,
            message: `captured ${relative}`,
            details: { file: relative, viewport: `${viewport.width}x${viewport.height}` },
          };
        })),
      );
    }

    result.status = pageStatus(result.checks);
    return result;
  } finally {
    result.durationMs = Math.round(performance.now() - started);
    await context.close().catch(() => undefined);
    options.onProgress?.({
      type: "page-end",
      target: target.name,
      path,
      viewport: viewport.name,
      status: result.status,
    });
  }
}

async function runLinksCommand(
  target: ResolvedTarget,
  profile: ResolvedProfile,
  baseUrl: string,
): Promise<TargetResult> {
  const started = performance.now();
  const crawl = await crawlLinks(baseUrl, {
    maxPages: profile.links.maxPages,
    maxDepth: profile.links.maxDepth,
    concurrency: profile.links.concurrency,
    timeoutMs: Math.min(15_000, target.timeoutMs),
  });
  const broken = crawl.broken;
  const check: CheckResult = {
    id: "links",
    status: broken.length === 0 ? "pass" : "fail",
    message:
      broken.length === 0
        ? `crawled ${crawl.pages.length} page${crawl.pages.length === 1 ? "" : "s"}; no broken internal links`
        : `${broken.length} broken link${broken.length === 1 ? "" : "s"} across ${crawl.pages.length} crawled page${crawl.pages.length === 1 ? "" : "s"}`,
    details: {
      crawled: crawl.pages.map((page) => ({
        url: page.url,
        status: page.status,
        depth: page.depth,
        links: page.links.length,
        ...(page.error ? { error: page.error } : {}),
      })),
      broken,
      externalLinks: crawl.externalCount,
    },
  };
  return {
    name: target.name,
    baseUrl,
    status: check.status === "fail" ? "fail" : "pass",
    durationMs: Math.round(performance.now() - started),
    pages: [
      {
        target: target.name,
        path: "(crawl)",
        url: baseUrl,
        viewport: "http",
        status: check.status === "fail" ? "fail" : "pass",
        durationMs: Math.round(performance.now() - started),
        checks: [check],
      },
    ],
  };
}

async function runTarget(
  browser: Browser | null,
  target: ResolvedTarget,
  profile: ResolvedProfile,
  options: ExecuteOptions,
  reportDir: string,
): Promise<TargetResult> {
  const started = performance.now();
  options.onProgress?.({ type: "target-start", target: target.name });
  const pages: PageResult[] = [];
  let targetError: string | undefined;
  let skippedReason: string | undefined;
  let runtimeBaseUrl = target.baseUrl;

  const finish = (status: Status, error?: string): TargetResult => {
    const result: TargetResult = {
      name: target.name,
      baseUrl: runtimeBaseUrl,
      status,
      durationMs: Math.round(performance.now() - started),
      pages,
      error,
      skippedReason,
    };
    options.onProgress?.({ type: "target-end", target: target.name, status });
    return result;
  };

  try {
    const result = await withTargetServer(target, async (baseUrl) => {
      runtimeBaseUrl = baseUrl;
      if (target.optional) {
        const probe = await preflight(baseUrl, target, profile.retryDelayMs);
        if (!probe.reachable) {
          skippedReason = `optional target unreachable: ${probe.error ?? "unknown error"}`;
          return finish("skip");
        }
      }

      if (options.command === "links") {
        const crawlResult = await runLinksCommand(target, profile, baseUrl);
        pages.push(...crawlResult.pages);
        return finish(crawlResult.status);
      }

      const checks = effectiveChecks(target, options.command);

      if (options.command === "run" && target.contract) {
        const contractStarted = performance.now();
        const contractChecks = await safeCheck("contract", () =>
          runContract(target, {
            timeoutMs: target.timeoutMs,
            retries: target.retries,
            retryDelayMs: profile.retryDelayMs,
            baseUrl,
          }),
        );
        pages.push({
          target: target.name,
          path: "(contract)",
          url: baseUrl,
          viewport: "http",
          status: pageStatus(contractChecks),
          durationMs: Math.round(performance.now() - contractStarted),
          checks: contractChecks,
        });
      }

      if (options.command === "contract") {
        if (!target.contract) {
          return finish("skip", undefined);
        }
        const contractStarted = performance.now();
        const contractChecks = await safeCheck("contract", () =>
          runContract(target, {
            timeoutMs: target.timeoutMs,
            retries: target.retries,
            retryDelayMs: profile.retryDelayMs,
            baseUrl,
          }),
        );
        pages.push({
          target: target.name,
          path: "(contract)",
          url: baseUrl,
          viewport: "http",
          status: pageStatus(contractChecks),
          durationMs: Math.round(performance.now() - contractStarted),
          checks: contractChecks,
        });
        return finish(pageStatus(contractChecks));
      }

      if (!browser) throw new Error("browser is not available");

      for (const viewport of target.viewports) {
        for (const path of target.paths) {
          const pageResult = await runPage(
            browser,
            target,
            baseUrl,
            path,
            viewport,
            checks,
            profile,
            reportDir,
            options,
          );
          pages.push(pageResult);
        }
      }

      return finish(worstStatus(pages.map((page) => page.status)));
    });
    return result;
  } catch (error) {
    targetError = describeError(error);
    return finish("fail", targetError);
  }
}

export async function executeProfile(options: ExecuteOptions): Promise<RunResult> {
  const { profile, command } = options;
  const startedAt = new Date();
  const started = performance.now();
  const reportDir = options.reportDir ?? profile.reportDir;
  await mkdir(reportDir, { recursive: true });

  const needsBrowser = command === "run" || command === "a11y";
  let browser: Browser | null = null;
  const targets: TargetResult[] = [];
  try {
    if (needsBrowser) {
      browser = await chromium.launch({ headless: options.headless ?? true });
    }
    for (const target of profile.targets) {
      targets.push(await runTarget(browser, target, profile, options, reportDir));
    }
  } finally {
    await browser?.close().catch(() => undefined);
  }

  const finishedAt = new Date();
  const result: RunResult = {
    tool: "assay",
    version: options.version,
    profile: profile.name,
    command,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: Math.round(performance.now() - started),
    summary: emptySummary(),
    targets,
  };
  result.summary = summarize(targets);
  return result;
}

export async function writeResult(result: RunResult, filePath: string): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}
