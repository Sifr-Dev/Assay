import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import type { CheckFlags, Viewport } from "./types.ts";

const DEFAULTS = {
  timeoutMs: 30_000,
  retries: 1,
  retryDelayMs: 500,
  viewports: [
    { name: "desktop", width: 1280, height: 800 },
    { name: "mobile", width: 390, height: 844 },
  ] satisfies Viewport[],
  checks: {
    title: true,
    landmarks: true,
    console: true,
    overflow: true,
    a11y: true,
    links: true,
    vitals: true,
    screenshot: true,
  } satisfies CheckFlags,
  budgets: { lcpMs: 2500, cls: 0.1 },
  links: { maxPages: 25, maxDepth: 2, concurrency: 4 },
  reportDir: ".assay",
  requiredLandmarks: ["main"],
};

const pathSchema = z
  .string()
  .min(1)
  .refine((value) => value.startsWith("/"), "path must start with '/'")
  .refine((value) => !value.includes(" "), "path must not contain spaces");

const viewportSchema = z
  .object({
    name: z.string().min(1).max(40),
    width: z.number().int().min(320).max(7680),
    height: z.number().int().min(240).max(4320),
  })
  .strict();

const budgetsSchema = z
  .object({
    lcpMs: z.number().positive().max(120_000).optional(),
    cls: z.number().min(0).max(10).optional(),
  })
  .strict();

const checksSchema = z
  .object({
    title: z.boolean().optional(),
    landmarks: z.boolean().optional(),
    console: z.boolean().optional(),
    overflow: z.boolean().optional(),
    a11y: z.boolean().optional(),
    links: z.boolean().optional(),
    vitals: z.boolean().optional(),
    screenshot: z.boolean().optional(),
  })
  .strict();

const serveRouteSchema = z
  .object({
    path: pathSchema,
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).default("GET"),
    status: z.number().int().min(100).max(599).default(200),
    body: z.string().optional(),
    json: z.unknown().optional(),
    headers: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const serveSchema = z
  .object({
    root: z.string().min(1),
    port: z.number().int().min(0).max(65535).default(0),
    routes: z.array(serveRouteSchema).default([]),
  })
  .strict();

export const assertionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("json"),
      pointer: z.string().min(1),
      equals: z.unknown(),
    })
    .strict(),
  z
    .object({
      type: z.literal("header"),
      name: z.string().min(1),
      equals: z.string(),
    })
    .strict(),
  z
    .object({
      type: z.literal("bodyContains"),
      value: z.string().min(1),
    })
    .strict(),
]);

export const contractCaseSchema = z
  .object({
    name: z.string().min(1).max(120),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).default("GET"),
    path: pathSchema,
    expectStatus: z.number().int().min(100).max(599).optional(),
    jsonBody: z.unknown().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    assertions: z.array(assertionSchema).default([]),
  })
  .strict();

const contractSchema = z
  .object({
    openapi: z.string().min(1).optional(),
    cases: z.array(contractCaseSchema).default([]),
  })
  .strict();

const targetSchema = z
  .object({
    name: z
      .string()
      .min(1)
      .max(60)
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, "target name must be a slug"),
    baseUrl: z.string().url(),
    paths: z.array(pathSchema).min(1).default(["/"]),
    viewports: z.array(viewportSchema).min(1).optional(),
    checks: checksSchema.optional(),
    budgets: budgetsSchema.optional(),
    retries: z.number().int().min(0).max(10).optional(),
    timeoutMs: z.number().int().min(1000).max(300_000).optional(),
    optional: z.boolean().default(false),
    expectedTitle: z.string().min(1).optional(),
    requiredLandmarks: z.array(z.string().min(1)).min(1).optional(),
    serve: serveSchema.optional(),
    contract: contractSchema.optional(),
  })
  .strict();

const profileSchema = z
  .object({
    targets: z.array(z.string().min(1)).min(1).optional(),
    viewports: z.array(viewportSchema).min(1).optional(),
    checks: checksSchema.optional(),
    budgets: budgetsSchema.optional(),
    retries: z.number().int().min(0).max(10).optional(),
    timeoutMs: z.number().int().min(1000).max(300_000).optional(),
    requiredLandmarks: z.array(z.string().min(1)).min(1).optional(),
    reportDir: z.string().min(1).optional(),
  })
  .strict();

const defaultsSchema = z
  .object({
    timeoutMs: z.number().int().min(1000).max(300_000).default(DEFAULTS.timeoutMs),
    retries: z.number().int().min(0).max(10).default(DEFAULTS.retries),
    retryDelayMs: z.number().int().min(0).max(30_000).default(DEFAULTS.retryDelayMs),
    viewports: z.array(viewportSchema).min(1).default(DEFAULTS.viewports),
    checks: checksSchema.default(DEFAULTS.checks),
    budgets: budgetsSchema.default(DEFAULTS.budgets),
    links: z
      .object({
        maxPages: z.number().int().min(1).max(500).default(DEFAULTS.links.maxPages),
        maxDepth: z.number().int().min(0).max(10).default(DEFAULTS.links.maxDepth),
        concurrency: z.number().int().min(1).max(16).default(DEFAULTS.links.concurrency),
      })
      .strict()
      .default(DEFAULTS.links),
    requiredLandmarks: z.array(z.string().min(1)).min(1).default(DEFAULTS.requiredLandmarks),
    reportDir: z.string().min(1).default(DEFAULTS.reportDir),
  })
  .strict();

export const configSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.literal(1),
    defaults: defaultsSchema.default(DEFAULTS),
    targets: z.array(targetSchema).min(1),
    profiles: z.record(z.string(), profileSchema).default({}),
  })
  .strict()
  .superRefine((config, ctx) => {
    const names = new Set<string>();
    config.targets.forEach((target, index) => {
      if (names.has(target.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["targets", index, "name"],
          message: `duplicate target name "${target.name}"`,
        });
      }
      names.add(target.name);
      const viewportNames = new Set<string>();
      for (const [viewportIndex, viewport] of (target.viewports ?? []).entries()) {
        if (viewportNames.has(viewport.name)) {
          ctx.addIssue({
            code: "custom",
            path: ["targets", index, "viewports", viewportIndex, "name"],
            message: `duplicate viewport name "${viewport.name}"`,
          });
        }
        viewportNames.add(viewport.name);
      }
      if (target.serve && target.serve.port !== 0) {
        const basePort = Number(new URL(target.baseUrl).port || "80");
        if (target.baseUrl.startsWith("http://") && basePort !== target.serve.port) {
          ctx.addIssue({
            code: "custom",
            path: ["targets", index, "serve", "port"],
            message: `serve.port ${target.serve.port} does not match baseUrl port ${basePort}`,
          });
        }
      }
      if (target.contract) {
        const caseNames = new Set<string>();
        target.contract.cases.forEach((contractCase, caseIndex) => {
          if (caseNames.has(contractCase.name)) {
            ctx.addIssue({
              code: "custom",
              path: ["targets", index, "contract", "cases", caseIndex, "name"],
              message: `duplicate contract case name "${contractCase.name}"`,
            });
          }
          caseNames.add(contractCase.name);
        });
      }
    });
    for (const [profileName, profile] of Object.entries(config.profiles)) {
      const viewportNames = new Set<string>();
      for (const [viewportIndex, viewport] of (profile.viewports ?? []).entries()) {
        if (viewportNames.has(viewport.name)) {
          ctx.addIssue({
            code: "custom",
            path: ["profiles", profileName, "viewports", viewportIndex, "name"],
            message: `duplicate viewport name "${viewport.name}"`,
          });
        }
        viewportNames.add(viewport.name);
      }
      for (const [targetIndex, targetName] of (profile.targets ?? []).entries()) {
        if (!names.has(targetName)) {
          ctx.addIssue({
            code: "custom",
            path: ["profiles", profileName, "targets", targetIndex],
            message: `unknown target "${targetName}"`,
          });
        }
      }
    }
  });

export type AssayConfig = z.infer<typeof configSchema>;
export type TargetConfig = z.infer<typeof targetSchema>;
export type ProfileConfig = z.infer<typeof profileSchema>;
export type ServeConfig = z.infer<typeof serveSchema>;
export type ServeRoute = z.infer<typeof serveRouteSchema>;
export type ContractConfig = z.infer<typeof contractSchema>;
export type ContractCase = z.infer<typeof contractCaseSchema>;

export interface ResolvedTarget {
  name: string;
  baseUrl: string;
  paths: string[];
  viewports: Viewport[];
  checks: CheckFlags;
  budgets: { lcpMs?: number; cls?: number };
  retries: number;
  timeoutMs: number;
  optional: boolean;
  expectedTitle?: string;
  requiredLandmarks: string[];
  serve?: { root: string; port: number; routes: ServeRoute[] };
  contract?: { openapi?: string; cases: ContractCase[] };
}

export interface ResolvedProfile {
  name: string;
  configDir: string;
  retryDelayMs: number;
  links: { maxPages: number; maxDepth: number; concurrency: number };
  reportDir: string;
  targets: ResolvedTarget[];
}

export class ConfigError extends Error {
  constructor(
    message: string,
    readonly issues: string[] = [],
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const location = issue.path.length ? issue.path.join(".") : "(root)";
    return `${location}: ${issue.message}`;
  });
}

export function parseConfig(raw: unknown): AssayConfig {
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = formatIssues(parsed.error);
    throw new ConfigError(`invalid assay config:\n  - ${issues.join("\n  - ")}`, issues);
  }
  return parsed.data;
}

export function loadConfig(configPath: string): { config: AssayConfig; configPath: string; configDir: string } {
  let text: string;
  try {
    text = readFileSync(configPath, "utf8");
  } catch (error) {
    throw new ConfigError(`cannot read config at ${configPath}: ${(error as Error).message}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`config at ${configPath} is not valid JSON: ${(error as Error).message}`);
  }
  return {
    config: parseConfig(raw),
    configPath: resolve(configPath),
    configDir: dirname(resolve(configPath)),
  };
}

export function selectProfile(config: AssayConfig, requested?: string): string {
  const names = Object.keys(config.profiles);
  if (requested) {
    if (!names.includes(requested)) {
      throw new ConfigError(
        `unknown profile "${requested}" (available: ${names.length ? names.join(", ") : "none"})`,
      );
    }
    return requested;
  }
  if (names.length === 1) return names[0]!;
  throw new ConfigError(
    names.length === 0
      ? "config defines no profiles; add at least one profile or pass --profile"
      : `multiple profiles defined; choose one with --profile (${names.join(", ")})`,
  );
}

export function resolveProfile(
  config: AssayConfig,
  profileName: string,
  configDir: string,
): ResolvedProfile {
  const profile = config.profiles[profileName];
  if (!profile) {
    throw new ConfigError(`unknown profile "${profileName}"`);
  }
  const selectedNames = profile.targets ?? config.targets.map((target) => target.name);
  const targets: ResolvedTarget[] = selectedNames.map((name) => {
    const target = config.targets.find((candidate) => candidate.name === name);
    if (!target) throw new ConfigError(`profile "${profileName}" references unknown target "${name}"`);

    const checks: CheckFlags = {
      ...config.defaults.checks,
      ...profile.checks,
      ...target.checks,
    } as CheckFlags;
    const viewports = target.viewports ?? profile.viewports ?? config.defaults.viewports;
    const budgets = {
      ...config.defaults.budgets,
      ...profile.budgets,
      ...target.budgets,
    };
    return {
      name: target.name,
      baseUrl: target.baseUrl.replace(/\/$/, ""),
      paths: [...new Set(target.paths)],
      viewports,
      checks,
      budgets,
      retries: target.retries ?? profile.retries ?? config.defaults.retries,
      timeoutMs: target.timeoutMs ?? profile.timeoutMs ?? config.defaults.timeoutMs,
      optional: target.optional,
      expectedTitle: target.expectedTitle,
      requiredLandmarks: target.requiredLandmarks ?? profile.requiredLandmarks ?? config.defaults.requiredLandmarks,
      serve: target.serve
        ? {
            root: resolve(configDir, target.serve.root),
            port: target.serve.port,
            routes: target.serve.routes,
          }
        : undefined,
      contract: target.contract
        ? {
            openapi: target.contract.openapi ? resolve(configDir, target.contract.openapi) : undefined,
            cases: target.contract.cases,
          }
        : undefined,
    };
  });

  return {
    name: profileName,
    configDir,
    retryDelayMs: config.defaults.retryDelayMs,
    links: config.defaults.links,
    reportDir: resolve(configDir, profile.reportDir ?? config.defaults.reportDir),
    targets,
  };
}
