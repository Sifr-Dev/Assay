# Architecture

**English** | [العربية](ar/architecture.md)

Assay is a command line program, not a service. A run reads one JSON
configuration file, opens a browser only when a browser check is requested,
writes reports, and exits. This document describes the parts in the order they
execute.

## Process lifecycle

`src/cli.ts` is the entry point. The `bin` entry in `package.json` points at it
and the shebang selects Bun.

1. `parseArgs` turns the argument vector into a command, a config path, an
   optional profile name, an optional report directory, an optional result file
   and a verbosity flag.
2. `loadConfig` reads the file synchronously, parses it with Zod, and rejects
   unknown keys so a misspelled check name cannot silently disable a check.
   `superRefine` adds the cross-field rules: unique target names, unique viewport
   names per target and profile, known target references in profiles, contract
   case name uniqueness, and agreement between `serve.port` and `baseUrl` when a
   fixed port is used.
3. `selectProfile` chooses the profile. A config with one profile needs no
   `--profile`; a config with several requires it.
4. `resolveProfile` produces `ResolvedTarget` values. Scalars resolve target,
   then profile, then defaults. `checks` merge shallowly in the same order.
   Relative `serve.root`, `contract.openapi` and `reportDir` values resolve
   against the directory containing the config file.
5. `executeProfile` creates the report directory, launches Chromium for `run`
   and `a11y`, executes every target in profile order, closes the browser in a
   `finally` block, and returns a `RunResult`.
6. `writeReports` writes `results.json`, `junit.xml` and `report.md`.
   `printResult` prints human output, then `main` returns the exit code.

`assay report` skips steps 2 to 5. It reads a saved `RunResult`, validates its
shape, and re-renders the three report files.

## Driver lifecycle

A browser is launched once per invocation with `chromium.launch`. Each page and
viewport pair gets a fresh `BrowserContext` and `Page`, so cookies, storage and
service workers do not leak between checks. The context is closed after the page
result is assembled, and the browser is closed when the whole profile finishes,
including when a target throws.

Navigation uses `page.goto` with `waitUntil: "load"` and the target `timeoutMs`.
After load, the runner waits for `networkidle` for at most five seconds, two
animation frames, and 200 ms. Those waits are capped and their failures are
ignored, so a page with a long-lived connection still produces a result.

Navigation is the only browser operation that is retried. `withRetry` retries
timeouts, connection errors and other transient failures with a base delay of
`retryDelayMs` and a cap of 20 seconds. Invalid URLs, protocol errors and
`net::ERR_ABORTED` are treated as deterministic and are not retried. A failed
navigation produces one `navigation` check with status `fail`.

`serve` targets use a Bun HTTP server. The server serves files below its root,
maps file extensions to MIME types, rejects path traversal, answers `405` for
unsupported methods, and serves configured routes before touching the file
system. When `serve.port` is `0`, the runner rewrites the target base URL to the
actual ephemeral port and stops the server in a `finally` block.

A target marked `optional` is probed with an HTTP `GET` before its checks run.
If the probe cannot connect, or returns a 5xx, the target is recorded as
`skip` with a reason. Optional targets exist for live sites that should report
without blocking CI.

## Check runner

`effectiveChecks` narrows the target's flags for the selected command.

| Command | Checks executed |
| --- | --- |
| `run` | Every enabled page check, plus contract cases when the target defines a contract. |
| `a11y` | Only `a11y`, and only if it is enabled. |
| `links` | One HTTP crawl, represented as a synthetic `(crawl)` page result. |
| `contract` | Contract cases only, represented as a synthetic `(contract)` page result. |

For `run` and `a11y`, the loops are viewport-major: every path at the first
viewport, then every path at the second. Targets and pages run sequentially.
The link crawler and the per-page link checker use a small promise pool with a
default concurrency of four.

Inside a page, checks run in a fixed order:

1. `title`
2. `landmarks`
3. `console`
4. `overflow`
5. `a11y`
6. `links`
7. `vitals.lcp`, `vitals.cls`
8. `screenshot`

The order matters for two reasons. Console collection starts before navigation,
so early errors are caught. Vitals are read before the screenshot, so a
full-page capture cannot change the measured layout shift.

Every check is wrapped in `safeCheck`. A thrown error becomes a failed check
with the message `check crashed: ...`, so one broken check cannot abort the rest
of the page or the run. A page fails when any check fails, is skipped when all
checks are skipped, and passes otherwise. A target takes the worst status of its
pages. A target with no pages can also fail, for example when its static server
cannot start.

Console collection listens to `console` events of type `error` and to
`pageerror`. Warnings are stored in details and never fail a check. Accessible
names, landmark counts and overflow are measured inside the page through
`page.evaluate`. axe-core is injected from the installed package as a script
tag, then run against the document with the tag set `wcag2a`, `wcag2aa`,
`wcag21a`, `wcag21aa`. Violations fail the check. Incomplete results are
recorded in details and do not fail it.

The web vitals collector is installed as an init script before navigation. It
registers buffered observers for `largest-contentful-paint` and `layout-shift`.
The page exposes the current values on `window.__assayVitals`, which the runner
reads after settling. A missing LCP entry produces a skipped `vitals.lcp` check,
not a pass.

## Contract runner

`runContract` executes each explicit case and, when an OpenAPI document is
configured, derives one case for every documented operation that is not already
covered. Derived cases use the first declared 2xx response as the expected
status.

For every case it sends one request, compares the status, and then evaluates the
configured assertions: RFC 6901 JSON pointer equality, exact header equality,
and body substring. When an OpenAPI document and a matching response schema
exist, the JSON body is validated against the implemented schema subset. Each
status, schema and assertion becomes its own check with a stable id:
`contract.<case>`, `contract.<case>.schema`, `contract.<case>.assertion<N>`.

Contract checks are HTTP only and do not use the browser. They are stateless:
no cookies persist between cases, and there is no request chaining.

## Reporting

All commands produce the same `RunResult` object:

```
tool, version, profile, command, startedAt, finishedAt, durationMs, summary
targets[]
  name, baseUrl, status, durationMs, error?, skippedReason?
  pages[]
    target, path, url, viewport, status, durationMs, error?
    checks[]: id, status, message, details?
    vitals?, links?, screenshot?
```

`summary` counts checks, not pages: `checks`, `passed`, `failed`, `skipped`,
plus `targets` and `pages`.

Three files are written:

- `results.json` is the full `RunResult`. It is the input for `assay report`.
- `junit.xml` has one test suite per target and one test case per check. A
  target with no pages gets one target-level test case. Failure bodies carry
  the check details as escaped JSON.
- `report.md` has a target table, the failure list, the skip list, measured
  vitals and screenshot paths.

Report paths are printed relative to the working directory when they are inside
it, and absolute otherwise. Screenshots live under
`screenshots/<target>/<viewport>/<path>.png` inside the report directory.

`isRunResult` validates the saved structure before rendering: required string
fields, a numeric summary, targets with a valid status, pages with a valid
status and checks with string ids, messages and a valid status. `readResultText`
then requires the saved summary to equal a fresh count of the targets, so a
stale or edited summary cannot change the exit code. A file that does not match
is rejected before any report is written.

No check has access to the reporting layer. Checks return `CheckResult` values,
and the runner decides the page, target and run status from them. That keeps
report formatting independent from browser logic.

## Extension points

There is no plugin loader. A new check is a function in `src/checks/` that
returns a `CheckResult` or an array of them, a flag in `CheckFlags` and the
config schema, a call in `runPage` (or a new command branch in `runTarget`), and
a test that proves both its pass and fail paths. The stable id is the contract
with downstream dashboards and JUnit consumers.
