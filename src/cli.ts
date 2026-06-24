#!/usr/bin/env bun
import { readFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import pkg from "../package.json";
import {
  ConfigError,
  loadConfig,
  resolveProfile,
  selectProfile,
  type ResolvedProfile,
} from "./config.ts";
import { readResultText, writeReports } from "./report.ts";
import { executeProfile, type Command, type ProgressEvent } from "./runner.ts";
import type { RunResult } from "./types.ts";

export type CliCommand = Command | "report" | "help" | "version";

export interface CliOptions {
  command: CliCommand;
  configPath: string;
  profile?: string;
  out?: string;
  input?: string;
  verbose: boolean;
}

const COMMANDS = new Set<string>(["run", "a11y", "links", "contract", "report"]);

export const HELP = `assay ${pkg.version} - browser, accessibility, link and contract checks

Usage:
  assay run       [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
  assay a11y      [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
  assay links     [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
  assay contract  [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
  assay report    --input <results.json> [--out <dir>]
  assay --help | --version

Options:
  --config <path>   config file (default: assay.config.json)
  --profile <name>  profile to execute (required when the config defines several)
  --out <dir>       report directory (default: from config, usually .assay)
  --input <path>    result JSON for the report command
  --verbose         print every check, not only failures

Exit codes:
  0 checks passed (skipped checks do not fail the run)
  1 at least one check failed
  2 usage, config or runtime error
`;

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    command: "help",
    configPath: "assay.config.json",
    verbose: false,
  };
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--help" || arg === "-h") {
      options.command = "help";
      return options;
    }
    if (arg === "--version" || arg === "-v") {
      options.command = "version";
      return options;
    }
    if (arg === "--verbose") {
      options.verbose = true;
      continue;
    }
    if (arg === "--config" || arg === "--profile" || arg === "--out" || arg === "--input") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new ConfigError(`${arg} requires a value`);
      index += 1;
      if (arg === "--config") options.configPath = value;
      if (arg === "--profile") options.profile = value;
      if (arg === "--out") options.out = value;
      if (arg === "--input") options.input = value;
      continue;
    }
    if (arg.startsWith("-")) throw new ConfigError(`unknown option: ${arg}`);
    positional.push(arg);
  }

  if (positional.length === 0) {
    options.command = "help";
    return options;
  }
  if (positional.length > 1) {
    throw new ConfigError(`unexpected arguments: ${positional.slice(1).join(" ")}`);
  }
  const command = positional[0]!;
  if (!COMMANDS.has(command)) {
    throw new ConfigError(`unknown command "${command}" (expected: run, a11y, links, contract, report)`);
  }
  options.command = command as CliCommand;
  if (options.command === "report" && !options.input) {
    options.input = ".assay/results.json";
  }
  return options;
}

function formatProgress(event: ProgressEvent): string | null {
  if (event.type === "page-start") {
    return `  ${event.path} [${event.viewport}]`;
  }
  if (event.type === "retry") return `  retry: ${event.message}`;
  if (event.type === "target-start") return `target ${event.target}`;
  if (event.type === "target-end") return `target ${event.target}: ${event.status}`;
  return null;
}

/** Report paths are shown relative to the working directory when they live inside it. */
export function displayPath(path: string): string {
  const rel = relative(process.cwd(), path);
  if (rel && !rel.startsWith("..")) return rel;
  return path;
}

function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** A run fails when a check fails or a target itself fails (for example, its server cannot start). */
export function hasFailure(result: RunResult): boolean {
  return result.summary.failed > 0 || result.targets.some((target) => target.status === "fail");
}

function printResult(result: RunResult, verbose: boolean): void {
  const summary = result.summary;
  for (const target of result.targets) {
    if (target.status === "skip" && target.skippedReason) {
      console.log(`skip ${target.name}: ${target.skippedReason}`);
    }
    for (const page of target.pages) {
      for (const check of page.checks) {
        if (check.status === "fail" || verbose) {
          const label = check.status === "fail" ? "FAIL" : check.status.toUpperCase();
          console.log(`${label} ${target.name} ${page.path} [${page.viewport}] ${check.id}: ${check.message}`);
        }
      }
    }
  }
  console.log("");
  console.log(
    `${countLabel(summary.checks, "check")}: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped; ${countLabel(summary.pages, "page")}; ${(result.durationMs / 1000).toFixed(2)}s`,
  );
}

async function runChecks(options: CliOptions): Promise<number> {
  const { config, configDir } = loadConfig(options.configPath);
  const profileName = selectProfile(config, options.profile);
  const profile: ResolvedProfile = resolveProfile(config, profileName, configDir);

  if (options.command !== "run" && options.command !== "a11y" && options.command !== "links" && options.command !== "contract") {
    throw new ConfigError("internal: report command reached runChecks");
  }

  const result = await executeProfile({
    profile,
    command: options.command,
    version: pkg.version,
    reportDir: options.out ? resolve(options.out) : undefined,
    onProgress: (event) => {
      const line = formatProgress(event);
      if (line) console.log(line);
    },
  });

  const reportDir = options.out ? resolve(options.out) : profile.reportDir;
  const paths = await writeReports(result, reportDir);
  printResult(result, options.verbose);
  console.log(
    `reports: ${displayPath(paths.json)}, ${displayPath(paths.junit)}, ${displayPath(paths.markdown)}`,
  );

  return hasFailure(result) ? 1 : 0;
}

async function runReport(options: CliOptions): Promise<number> {
  const input = resolve(options.input ?? ".assay/results.json");
  let text: string;
  try {
    text = await readFile(input, "utf8");
  } catch (error) {
    throw new ConfigError(`cannot read ${input}: ${(error as Error).message}`);
  }
  const result = await readResultText(text);
  const outDir = options.out ? resolve(options.out) : dirname(input);
  const paths = await writeReports(result, outDir);
  console.log(`read ${displayPath(input)} (profile ${result.profile}, ${countLabel(result.summary.checks, "check")})`);
  console.log(`wrote ${displayPath(paths.json)}, ${displayPath(paths.junit)}, ${displayPath(paths.markdown)}`);
  return hasFailure(result) ? 1 : 0;
}

export async function main(argv: string[]): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`error: ${(error as Error).message}`);
    console.error("run `assay --help` for usage");
    return 2;
  }

  if (options.command === "help") {
    console.log(HELP);
    return 0;
  }
  if (options.command === "version") {
    console.log(pkg.version);
    return 0;
  }

  try {
    if (options.command === "report") return await runReport(options);
    return await runChecks(options);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`config error: ${error.message}`);
      return 2;
    }
    console.error(`error: ${(error as Error).message}`);
    if (options.verbose && error instanceof Error && error.stack) console.error(error.stack);
    return 2;
  }
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
