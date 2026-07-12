import type { Page } from "playwright";
import type { CheckResult, LinkResult } from "../types.ts";

const SKIPPED_PROTOCOLS = new Set(["mailto:", "tel:", "javascript:", "data:", "sms:", "blob:"]);

export function normalizeLink(href: string, baseUrl: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed === "#" || trimmed.startsWith("#")) return null;
  if (SKIPPED_PROTOCOLS.has(trimmed.slice(0, trimmed.indexOf(":") + 1).toLowerCase())) return null;
  let url: URL;
  try {
    url = new URL(trimmed, baseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  return url.toString();
}

export async function mapPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  results.length = items.length;
  let cursor = 0;
  const size = Math.max(1, Math.min(limit, items.length));
  const runners = Array.from({ length: size }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]!);
    }
  });
  await Promise.all(runners);
  return results;
}

export interface CheckUrlOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function checkUrl(url: string, options: CheckUrlOptions = {}): Promise<LinkResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;

  const request = async (method: "HEAD" | "GET"): Promise<Response> => {
    return fetchImpl(url, {
      method,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "assay-link-check/0.1" },
    });
  };

  try {
    let response = await request("HEAD");
    if (response.status === 405 || response.status === 501 || response.status === 403) {
      await response.body?.cancel();
      response = await request("GET");
    }
    const ok = response.status >= 200 && response.status < 400;
    await response.body?.cancel();
    return { url, status: response.status, ok };
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    try {
      const response = await request("GET");
      const ok = response.status >= 200 && response.status < 400;
      await response.body?.cancel();
      return { url, status: response.status, ok };
    } catch {
      return { url, status: null, ok: false, error: cause };
    }
  }
}

export async function checkUrls(
  urls: string[],
  options: CheckUrlOptions & { concurrency?: number } = {},
): Promise<LinkResult[]> {
  const unique = [...new Set(urls)];
  return mapPool(unique, options.concurrency ?? 4, (url) => checkUrl(url, options));
}

function isInternal(url: string, baseUrl: string): boolean {
  try {
    return new URL(url).origin === new URL(baseUrl).origin;
  } catch {
    return false;
  }
}

export interface PageLinks {
  internal: string[];
  external: string[];
  fragments: Array<{ target: string; exists: boolean }>;
}

export async function extractPageLinks(page: Page, baseUrl: string): Promise<PageLinks> {
  const raw = await page.$$eval("a[href]", (anchors) =>
    anchors.map((anchor) => ({
      href: (anchor as HTMLAnchorElement).href,
      rawHref: anchor.getAttribute("href") ?? "",
    })),
  );

  const internal = new Set<string>();
  const external = new Set<string>();
  const fragments: Array<{ target: string; exists: boolean }> = [];
  const pageUrl = new URL(page.url());

  for (const link of raw) {
    const hashIndex = link.rawHref.indexOf("#");
    if (hashIndex >= 0) {
      const fragment = decodeURIComponent(link.rawHref.slice(hashIndex + 1));
      if (fragment) {
        try {
          const target = new URL(link.href);
          if (target.origin === pageUrl.origin && target.pathname === pageUrl.pathname) {
            const exists = await page.evaluate((id) => document.getElementById(id) !== null, fragment);
            if (!fragments.some((entry) => entry.target === fragment)) {
              fragments.push({ target: fragment, exists });
            }
          }
        } catch {
          // Ignore unparseable fragments.
        }
      }
    }

    const normalized = normalizeLink(link.rawHref, page.url());
    if (!normalized) continue;
    if (isInternal(normalized, baseUrl)) internal.add(normalized);
    else external.add(normalized);
  }

  return { internal: [...internal].sort(), external: [...external].sort(), fragments };
}

export async function checkPageLinks(
  page: Page,
  baseUrl: string,
  options: CheckUrlOptions & { concurrency?: number } = {},
): Promise<{ check: CheckResult; links: LinkResult[] }> {
  const extracted = await extractPageLinks(page, baseUrl);
  const results = await checkUrls(extracted.internal, options);
  const broken = results.filter((result) => !result.ok);
  const brokenFragments = extracted.fragments.filter((fragment) => !fragment.exists);

  const details: Record<string, unknown> = {
    internal: extracted.internal.length,
    external: extracted.external.length,
    fragments: extracted.fragments,
    broken: broken.map((result) => ({
      url: result.url,
      status: result.status,
      error: result.error,
    })),
    externalLinks: extracted.external.slice(0, 50),
  };

  if (broken.length > 0 || brokenFragments.length > 0) {
    const parts: string[] = [];
    if (broken.length > 0) {
      parts.push(
        `${broken.length} broken internal link${broken.length === 1 ? "" : "s"}`,
      );
    }
    if (brokenFragments.length > 0) {
      parts.push(
        `${brokenFragments.length} missing fragment target${brokenFragments.length === 1 ? "" : "s"}`,
      );
    }
    return {
      check: {
        id: "links",
        status: "fail",
        message: parts.join(", "),
        details,
      },
      links: results,
    };
  }

  return {
    check: {
      id: "links",
      status: "pass",
      message: `${results.length} internal link${results.length === 1 ? "" : "s"} reachable, ${extracted.external.length} external ignored`,
      details,
    },
    links: results,
  };
}

const ANCHOR_PATTERN = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

export function extractAnchorsFromHtml(html: string, baseUrl: string): string[] {
  const found = new Set<string>();
  for (const match of html.matchAll(ANCHOR_PATTERN)) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? "").replace(/&amp;/g, "&");
    const normalized = normalizeLink(raw, baseUrl);
    if (normalized) found.add(normalized);
  }
  return [...found].sort();
}

export interface CrawlPage {
  url: string;
  status: number | null;
  depth: number;
  error?: string;
  links: string[];
}

export interface CrawlResult {
  baseUrl: string;
  pages: CrawlPage[];
  broken: LinkResult[];
  externalCount: number;
}

export interface CrawlOptions {
  maxPages?: number;
  maxDepth?: number;
  concurrency?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Breadth-first crawl of same-origin anchors. HTML is parsed with an anchor regex, not a DOM. */
export async function crawlLinks(baseUrl: string, options: CrawlOptions = {}): Promise<CrawlResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxPages = options.maxPages ?? 25;
  const maxDepth = options.maxDepth ?? 2;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const start = new URL(baseUrl);
  start.hash = "";
  const queue: Array<{ url: string; depth: number }> = [{ url: start.toString(), depth: 0 }];
  const visited = new Set<string>();
  const pages: CrawlPage[] = [];
  const external = new Set<string>();

  while (queue.length > 0 && visited.size < maxPages) {
    const batch: Array<{ url: string; depth: number }> = [];
    while (queue.length > 0 && batch.length < (options.concurrency ?? 4) && visited.size + batch.length < maxPages) {
      const item = queue.shift()!;
      if (visited.has(item.url)) continue;
      visited.add(item.url);
      batch.push(item);
    }
    if (batch.length === 0) break;

    const results = await mapPool(batch, options.concurrency ?? 4, async (item) => {
      let response: Response;
      try {
        response = await fetchImpl(item.url, {
          redirect: "follow",
          signal: AbortSignal.timeout(timeoutMs),
          headers: { "user-agent": "assay-link-crawler/0.1" },
        });
      } catch (error) {
        return {
          page: {
            url: item.url,
            status: null,
            depth: item.depth,
            error: error instanceof Error ? error.message : String(error),
            links: [],
          } satisfies CrawlPage,
          discovered: [] as string[],
        };
      }
      const contentType = response.headers.get("content-type") ?? "";
      const status = response.status;
      let links: string[] = [];
      if (contentType.includes("text/html") && item.depth < maxDepth && status < 400) {
        const html = await response.text();
        links = extractAnchorsFromHtml(html, item.url);
      } else {
        await response.body?.cancel();
      }
      return {
        page: { url: item.url, status, depth: item.depth, links } satisfies CrawlPage,
        discovered: links,
      };
    });

    for (const result of results) {
      pages.push(result.page);
      for (const link of result.discovered) {
        if (!isInternal(link, baseUrl)) {
          external.add(link);
          continue;
        }
        if (!visited.has(link) && result.page.depth + 1 <= maxDepth) {
          queue.push({ url: link, depth: result.page.depth + 1 });
        }
      }
    }
  }

  const broken = pages
    .filter((page) => page.status === null || page.status >= 400)
    .map((page) => ({
      url: page.url,
      status: page.status,
      ok: false,
      ...(page.error ? { error: page.error } : {}),
    }));

  return { baseUrl: start.toString(), pages, broken, externalCount: external.size };
}
