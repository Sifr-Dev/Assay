import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  checkUrl,
  checkUrls,
  crawlLinks,
  extractAnchorsFromHtml,
  mapPool,
  normalizeLink,
} from "../src/checks/links.ts";
import { startStaticServer, type StaticServer } from "../src/server.ts";
import { FIXTURE_ROOT } from "./helpers.ts";

let server: StaticServer;

beforeAll(async () => {
  server = await startStaticServer({ root: FIXTURE_ROOT, port: 0 });
});

afterAll(async () => {
  await server?.stop();
});

describe("link normalization and extraction", () => {
  test("normalizes relative links and strips fragments", () => {
    expect(normalizeLink("/about.html", "https://example.com/docs/")).toBe(
      "https://example.com/about.html",
    );
    expect(normalizeLink("../about.html#team", "https://example.com/docs/page")).toBe(
      "https://example.com/about.html",
    );
    expect(normalizeLink("#section", "https://example.com/")).toBeNull();
    expect(normalizeLink("mailto:hi@example.com", "https://example.com/")).toBeNull();
    expect(normalizeLink("javascript:void(0)", "https://example.com/")).toBeNull();
  });

  test("extracts and deduplicates anchors from html", () => {
    const html = `
      <a href="/one">one</a>
      <a href='/two'>two</a>
      <a href=/three>three</a>
      <a href="/one#frag">one again</a>
      <a href="mailto:x@example.com">mail</a>
      <a href="https://other.example/x?y=1&amp;z=2">external</a>
    `;
    expect(extractAnchorsFromHtml(html, "https://example.com/")).toEqual([
      "https://example.com/one",
      "https://example.com/three",
      "https://example.com/two",
      "https://other.example/x?y=1&z=2",
    ]);
  });
});

describe("link checking", () => {
  test("reports reachable and missing URLs", async () => {
    const ok = await checkUrl(`${server.url}/about.html`);
    expect(ok.ok).toBe(true);
    expect(ok.status).toBe(200);

    const missing = await checkUrl(`${server.url}/missing.html`);
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe(404);

    const results = await checkUrls(
      [`${server.url}/`, `${server.url}/`, `${server.url}/missing.html`],
      { concurrency: 2 },
    );
    expect(results).toHaveLength(2);
  });

  test("crawls same-origin pages and flags broken targets", async () => {
    const crawl = await crawlLinks(`${server.url}/broken.html`, {
      maxDepth: 1,
      maxPages: 10,
      concurrency: 2,
    });
    expect(crawl.pages.some((page) => page.url.endsWith("/broken.html"))).toBe(true);
    expect(crawl.broken.some((link) => link.url.endsWith("/missing-page.html"))).toBe(true);
    expect(crawl.broken.every((link) => link.ok === false)).toBe(true);
  });

  test("crawl of clean pages has no broken links and respects maxPages", async () => {
    const crawl = await crawlLinks(`${server.url}/`, { maxDepth: 2, maxPages: 2, concurrency: 2 });
    expect(crawl.pages).toHaveLength(2);
    expect(crawl.broken).toEqual([]);
  });

  test("mapPool never exceeds the concurrency limit", async () => {
    let active = 0;
    let peak = 0;
    const results = await mapPool([1, 2, 3, 4, 5, 6], 2, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return value * 2;
    });
    expect(results).toEqual([2, 4, 6, 8, 10, 12]);
    expect(peak).toBeLessThanOrEqual(2);
  });
});
