import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { ServeRoute } from "./config.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

export interface StaticServerOptions {
  root: string;
  port?: number;
  routes?: ServeRoute[];
  hostname?: string;
}

export interface StaticServer {
  url: string;
  port: number;
  root: string;
  stop(): Promise<void>;
}

function matchRoute(routes: ServeRoute[], method: string, pathname: string): ServeRoute | undefined {
  return routes.find((route) => route.method === method && route.path === pathname);
}

function routeResponse(route: ServeRoute): Response {
  const headers = new Headers(route.headers ?? {});
  if (route.json !== undefined) {
    headers.set("content-type", "application/json; charset=utf-8");
    return new Response(JSON.stringify(route.json), { status: route.status, headers });
  }
  headers.set("content-type", headers.get("content-type") ?? "text/plain; charset=utf-8");
  return new Response(route.body ?? null, { status: route.status, headers });
}

async function fileResponse(path: string): Promise<Response> {
  const body = await readFile(path);
  const headers = new Headers({
    "content-type": MIME[extname(path).toLowerCase()] ?? "application/octet-stream",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  return new Response(body, { status: 200, headers });
}

export async function startStaticServer(options: StaticServerOptions): Promise<StaticServer> {
  const root = resolve(options.root);
  if (!existsSync(root)) throw new Error(`static root does not exist: ${root}`);
  if (!statSync(root).isDirectory()) throw new Error(`static root is not a directory: ${root}`);
  const hostname = options.hostname ?? "127.0.0.1";
  const routes = options.routes ?? [];

  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({
      hostname,
      port: options.port ?? 0,
      async fetch(request) {
        const url = new URL(request.url);
        const method = request.method === "HEAD" ? "GET" : request.method;
        const mocked = matchRoute(routes, method, url.pathname);
        if (mocked) {
          const response = routeResponse(mocked);
          if (request.method === "HEAD") return new Response(null, { status: response.status, headers: response.headers });
          return response;
        }

        if (method !== "GET") {
          return new Response("method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
        }

        let pathname: string;
        try {
          pathname = decodeURIComponent(url.pathname);
        } catch {
          return new Response("bad request", { status: 400 });
        }
        if (pathname.includes("\0")) return new Response("bad request", { status: 400 });

        const relative = pathname.replace(/^\/+/, "");
        let candidate = resolve(root, relative);
        if (candidate !== root && !candidate.startsWith(root + sep)) {
          return new Response("forbidden", { status: 403 });
        }
        if (pathname.endsWith("/") || candidate === root) candidate = resolve(candidate, "index.html");
        if (existsSync(candidate) && statSync(candidate).isDirectory()) {
          candidate = resolve(candidate, "index.html");
        }
        if (!existsSync(candidate) || !statSync(candidate).isFile()) {
          return new Response("not found", {
            status: 404,
            headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
          });
        }
        return fileResponse(candidate);
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`cannot start static server on ${hostname}:${options.port ?? 0}: ${message}`);
  }

  return {
    url: `http://${hostname}:${server.port}`,
    port: server.port ?? options.port ?? 0,
    root,
    async stop() {
      server.stop(true);
    },
  };
}
