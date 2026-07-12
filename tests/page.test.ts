import { describe, expect, test } from "bun:test";
import {
  checkConsoleErrors,
  checkVitals,
  landmarkSelector,
} from "../src/checks/page.ts";

describe("page check helpers", () => {
  test("maps landmark names to selectors and leaves raw selectors alone", () => {
    expect(landmarkSelector("main")).toBe('main, [role="main"]');
    expect(landmarkSelector("nav")).toBe('nav, [role="navigation"]');
    expect(landmarkSelector("search")).toBe('[role="search"]');
    expect(landmarkSelector("#app > section.hero")).toBe("#app > section.hero");
  });

  test("fails when LCP or CLS exceeds its budget", () => {
    const checks = checkVitals({ lcpMs: 2600, cls: 0.2 }, { lcpMs: 2500, cls: 0.1 });
    expect(checks.map((check) => [check.id, check.status])).toEqual([
      ["vitals.lcp", "fail"],
      ["vitals.cls", "fail"],
    ]);
    expect(checks[0]!.message).toContain("LCP 2600ms exceeds budget 2500ms");
    expect(checks[1]!.message).toContain("CLS 0.2 exceeds budget 0.1");
  });

  test("passes budgets at the boundary and skips measurements that are absent", () => {
    const passing = checkVitals({ lcpMs: 2500, cls: 0.1 }, { lcpMs: 2500, cls: 0.1 });
    expect(passing.every((check) => check.status === "pass")).toBe(true);

    const skipped = checkVitals({ lcpMs: null, cls: null }, { lcpMs: 2500, cls: 0.1 });
    expect(skipped.map((check) => check.status)).toEqual(["skip", "skip"]);
  });

  test("emits no checks when no budget is configured", () => {
    expect(checkVitals({ lcpMs: 9000, cls: 9 }, {})).toEqual([]);
  });

  test("collapses duplicate console errors and keeps warnings non-fatal", () => {
    const collector = { errors: ["boom", "boom", "second"], warnings: ["careful"] };
    const check = checkConsoleErrors(collector);
    expect(check.status).toBe("fail");
    expect(check.message).toBe("2 console errors");
    expect(check.details?.errors).toEqual(["boom", "second"]);
    expect(check.details?.warnings).toEqual(["careful"]);
  });

  test("passes when only warnings were collected", () => {
    const check = checkConsoleErrors({ errors: [], warnings: ["careful"] });
    expect(check.status).toBe("pass");
    expect(check.message).toBe("no console errors");
  });
});
