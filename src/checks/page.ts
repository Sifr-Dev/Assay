import type { Page } from "playwright";
import type { CheckResult, Vitals } from "../types.ts";

export const VITALS_INIT_SCRIPT = `(() => {
  const state = { lcpMs: null, cls: 0 };
  try {
    Object.defineProperty(window, "__assayVitals", { value: state, configurable: true });
  } catch (error) {
    return;
  }
  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last && typeof last.startTime === "number") state.lcpMs = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch (error) {
    // LCP is not available in every engine.
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) state.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch (error) {
    // CLS is not available in every engine.
  }
})();`;

export interface ConsoleCollector {
  errors: string[];
  warnings: string[];
}

export function collectConsole(page: Page): ConsoleCollector {
  const collector: ConsoleCollector = { errors: [], warnings: [] };
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") collector.errors.push(text);
    if (message.type() === "warning") collector.warnings.push(text);
  });
  page.on("pageerror", (error) => {
    collector.errors.push(`uncaught exception: ${error.message}`);
  });
  return collector;
}

const LANDMARK_SELECTORS: Record<string, string> = {
  main: 'main, [role="main"]',
  nav: 'nav, [role="navigation"]',
  header: 'header, [role="banner"]',
  footer: 'footer, [role="contentinfo"]',
  aside: 'aside, [role="complementary"]',
  form: 'form, [role="form"]',
  search: '[role="search"]',
};

export function landmarkSelector(name: string): string {
  return LANDMARK_SELECTORS[name] ?? name;
}

export interface LandmarkReport {
  name: string;
  selector: string;
  count: number;
}

export async function checkLandmarks(page: Page, required: string[]): Promise<CheckResult> {
  const reports = await page.evaluate((names: string[]) => {
    return names.map((name) => {
      const selectors: Record<string, string> = {
        main: 'main, [role="main"]',
        nav: 'nav, [role="navigation"]',
        header: 'header, [role="banner"]',
        footer: 'footer, [role="contentinfo"]',
        aside: 'aside, [role="complementary"]',
        form: 'form, [role="form"]',
        search: '[role="search"]',
      };
      const selector = selectors[name] ?? name;
      let count = 0;
      try {
        count = document.querySelectorAll(selector).length;
      } catch {
        count = -1;
      }
      return { name, selector, count };
    });
  }, required);

  const missing = reports.filter((report) => report.count <= 0);
  const invalid = reports.filter((report) => report.count < 0);
  if (invalid.length > 0) {
    return {
      id: "landmarks",
      status: "fail",
      message: `invalid landmark selector: ${invalid.map((report) => report.selector).join(", ")}`,
      details: { landmarks: reports },
    };
  }
  if (missing.length > 0) {
    return {
      id: "landmarks",
      status: "fail",
      message: `missing required landmark${missing.length === 1 ? "" : "s"}: ${missing
        .map((report) => report.name)
        .join(", ")}`,
      details: { landmarks: reports },
    };
  }
  return {
    id: "landmarks",
    status: "pass",
    message: `landmarks present: ${required.join(", ")}`,
    details: { landmarks: reports },
  };
}

export async function checkTitle(
  page: Page,
  expectedTitle?: string,
): Promise<CheckResult> {
  const title = await page.title();
  if (!title.trim()) {
    return { id: "title", status: "fail", message: "page title is empty" };
  }
  if (expectedTitle !== undefined && title.trim() !== expectedTitle) {
    return {
      id: "title",
      status: "fail",
      message: `title mismatch: expected "${expectedTitle}", received "${title.trim()}"`,
      details: { expected: expectedTitle, actual: title.trim() },
    };
  }
  return {
    id: "title",
    status: "pass",
    message: expectedTitle ? `title matches "${expectedTitle}"` : `title: "${title.trim()}"`,
    details: { actual: title.trim() },
  };
}

export interface OverflowReport {
  scrollWidth: number;
  clientWidth: number;
  overflowPx: number;
}

export async function checkOverflow(page: Page): Promise<CheckResult> {
  const report = await page.evaluate(() => {
    const documentElement = document.documentElement;
    const body = document.body;
    const scrollWidth = Math.max(documentElement.scrollWidth, body ? body.scrollWidth : 0);
    const clientWidth = Math.max(documentElement.clientWidth, window.innerWidth || 0);
    return { scrollWidth, clientWidth, overflowPx: scrollWidth - clientWidth };
  });
  if (report.overflowPx > 1) {
    return {
      id: "overflow",
      status: "fail",
      message: `horizontal overflow of ${report.overflowPx}px (${report.scrollWidth}px content, ${report.clientWidth}px viewport)`,
      details: report,
    };
  }
  return {
    id: "overflow",
    status: "pass",
    message: `no horizontal overflow (${report.scrollWidth}px content, ${report.clientWidth}px viewport)`,
    details: report,
  };
}

export async function readVitals(page: Page): Promise<Vitals | null> {
  return page.evaluate(() => {
    const value = (window as unknown as { __assayVitals?: { lcpMs: number | null; cls: number } })
      .__assayVitals;
    if (!value) return null;
    return {
      lcpMs: typeof value.lcpMs === "number" ? Math.round(value.lcpMs * 100) / 100 : null,
      cls: Math.round(value.cls * 10_000) / 10_000,
    };
  });
}

export function checkVitals(
  vitals: Vitals,
  budgets: { lcpMs?: number; cls?: number },
): CheckResult[] {
  const checks: CheckResult[] = [];
  if (budgets.lcpMs !== undefined) {
    if (vitals.lcpMs === null) {
      checks.push({
        id: "vitals.lcp",
        status: "skip",
        message: "no largest-contentful-paint entry was observed",
        details: { budgetMs: budgets.lcpMs },
      });
    } else if (vitals.lcpMs > budgets.lcpMs) {
      checks.push({
        id: "vitals.lcp",
        status: "fail",
        message: `LCP ${vitals.lcpMs}ms exceeds budget ${budgets.lcpMs}ms`,
        details: { measuredMs: vitals.lcpMs, budgetMs: budgets.lcpMs },
      });
    } else {
      checks.push({
        id: "vitals.lcp",
        status: "pass",
        message: `LCP ${vitals.lcpMs}ms within budget ${budgets.lcpMs}ms`,
        details: { measuredMs: vitals.lcpMs, budgetMs: budgets.lcpMs },
      });
    }
  }
  if (budgets.cls !== undefined) {
    if (vitals.cls === null) {
      checks.push({
        id: "vitals.cls",
        status: "skip",
        message: "cumulative layout shift could not be measured",
        details: { budget: budgets.cls },
      });
    } else if (vitals.cls > budgets.cls) {
      checks.push({
        id: "vitals.cls",
        status: "fail",
        message: `CLS ${vitals.cls} exceeds budget ${budgets.cls}`,
        details: { measured: vitals.cls, budget: budgets.cls },
      });
    } else {
      checks.push({
        id: "vitals.cls",
        status: "pass",
        message: `CLS ${vitals.cls} within budget ${budgets.cls}`,
        details: { measured: vitals.cls, budget: budgets.cls },
      });
    }
  }
  return checks;
}

export function checkConsoleErrors(collector: ConsoleCollector): CheckResult {
  if (collector.errors.length > 0) {
    const unique = [...new Set(collector.errors)];
    return {
      id: "console",
      status: "fail",
      message: `${unique.length} console error${unique.length === 1 ? "" : "s"}`,
      details: { errors: unique.slice(0, 20), warnings: collector.warnings.slice(0, 20) },
    };
  }
  return {
    id: "console",
    status: "pass",
    message: "no console errors",
    details: { warnings: collector.warnings.slice(0, 20) },
  };
}
