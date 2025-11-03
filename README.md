# Assay

[![CI](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml/badge.svg)](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Assay is a Bun + TypeScript toolkit that drives Playwright against a local
fixture server or a real site, runs browser, accessibility, link and API
contract checks, and writes JUnit XML, JSON and Markdown reports.

It is built for repeatable checks rather than a dashboard: every run has a
deterministic exit code, every check has a stable id, and the output can be
consumed by CI, a terminal, or a script.

## What it checks

| Check | Id | Fails when |
| --- | --- | --- |
| Document title | `title` | The title is empty, or differs from `expectedTitle` when set. |
| Landmarks | `landmarks` | A required landmark (`main` by default) is missing. |
| Console errors | `console` | The page logs a console error or throws an uncaught exception. |
| Horizontal overflow | `overflow` | `scrollWidth` exceeds the viewport width by more than 1px. |
| Accessibility | `a11y` | axe-core reports a WCAG 2.0/2.1 A/AA violation. |
| Internal links | `links` | An internal link is unreachable or a same-page fragment target is missing. |
| Web vitals | `vitals.lcp`, `vitals.cls` | LCP or CLS exceeds the configured budget. |
| Screenshot | `screenshot` | The full-page screenshot cannot be written. |
| API contract | `contract.*` | An HTTP status, header, JSON pointer, body substring or OpenAPI response schema does not match. |

Checks are enabled per target, with profile and default fallbacks.

## Requirements

- [Bun](https://bun.sh) 1.2 or newer (developed with 1.4.4)
- Chromium for Playwright: `bunx playwright install chromium`

There is no build step. Bun runs the TypeScript sources directly.

## Quick start

```sh
bun install
bunx playwright install chromium
bun run assay run --profile fixture
```

The checked-in `fixture` profile starts a local static server on an ephemeral
port, serves `fixtures/site`, and runs every enabled check against three pages
at desktop and mobile viewports. It also exercises the inline mock API through
the contract runner.

## CLI

```
assay run       [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay a11y      [--config <path>] [--profile <name>] [--out <dir>]
assay links     [--config <path>] [--profile <name>] [--out <dir>]
assay contract  [--config <path>] [--profile <name>] [--out <dir>]
assay report    --input <results.json> [--out <dir>]
assay --help | --version
```

| Option | Meaning |
| --- | --- |
| `--config <path>` | Config file. Defaults to `assay.config.json`. |
| `--profile <name>` | Profile to execute. Required when the config defines more than one profile. |
| `--out <dir>` | Report directory. Overrides the profile's `reportDir`. |
| `--input <path>` | Result JSON for `assay report`. Defaults to `.assay/results.json`. |
| `--verbose` | Print passing checks as well as failures. |

Exit codes:

| Code | Meaning |
| ---: | --- |
| `0` | The run completed and no check failed. Skips do not fail a run. |
| `1` | At least one check or target failed. |
| `2` | Usage, config or runtime error. |

Examples:

```sh
bun run assay a11y --profile fixture
bun run assay links --profile fixture
bun run assay contract --profile fixture
bun run assay run --profile live --out .assay/live
bun run assay report --input .assay/fixture/results.json --out /tmp/assay-report
```

`a11y` runs only axe, `links` performs an HTTP crawl of same-origin anchors, and
`contract` runs only contract cases. `run` runs the target's enabled browser
checks and, when a target has a `contract` block, the contract cases too.

## Configuration

Assay reads a JSON file validated with Zod. Unknown fields are rejected so a
typo cannot silently disable a check. The checked-in
[`assay.config.json`](assay.config.json) is a complete working example.

### Top level

```json
{
  "version": 1,
  "defaults": {},
  "targets": [],
  "profiles": {}
}
```

`version` must be `1`. `targets` needs at least one entry. `profiles` maps a
profile name to a selection and overrides.

### Defaults

| Field | Default | Notes |
| --- | --- | --- |
| `timeoutMs` | `30000` | Per navigation and per HTTP request. |
| `retries` | `1` | Additional attempts after the first, 0–10. |
| `retryDelayMs` | `500` | Base delay for capped exponential backoff. |
| `viewports` | desktop 1280×800, mobile 390×844 | Applied when a profile or target does not set them. |
| `checks` | all enabled | See the check table above. |
| `budgets` | `{ "lcpMs": 2500, "cls": 0.1 }` | Either key can be omitted to skip that budget. |
| `links` | `{ "maxPages": 25, "maxDepth": 2, "concurrency": 4 }` | Used by the `links` crawl. |
| `requiredLandmarks` | `["main"]` | Names or raw CSS selectors. |
| `reportDir` | `.assay` | Relative to the config file. |

### Targets

```json
{
  "name": "fixture",
  "baseUrl": "http://127.0.0.1:4173",
  "paths": ["/", "/about.html"],
  "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
  "checks": { "screenshot": false },
  "budgets": { "lcpMs": 2500, "cls": 0.1 },
  "retries": 1,
  "timeoutMs": 30000,
  "optional": false,
  "expectedTitle": "Optional exact title",
  "requiredLandmarks": ["main", "nav"],
  "serve": { "root": "./fixtures/site", "port": 0, "routes": [] },
  "contract": { "openapi": "./fixtures/openapi.json", "cases": [] }
}
```

- `baseUrl` must be an absolute URL. `paths` must start with `/`.
- `optional: true` means an unreachable target is reported as skipped instead of
  failed. This is how the live-site target stays out of the required CI path.
- `serve.port: 0` starts the static server on an ephemeral port and rewrites the
  target URL to the actual port. With a non-zero port, the port must match
  `baseUrl`.
- `serve.routes` adds inline mock endpoints before filesystem lookup. A route
  has `path`, `method`, `status`, `body` or `json`, and optional `headers`.
- `contract.openapi` is a file path resolved relative to the config file.

### Profiles

```json
{
  "fixture": {
    "targets": ["fixture"],
    "reportDir": ".assay/fixture",
    "retries": 1,
    "timeoutMs": 30000,
    "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
    "checks": { "a11y": true },
    "budgets": { "lcpMs": 2500 },
    "requiredLandmarks": ["main"]
  }
}
```

Resolution order for `viewports`, `retries`, `timeoutMs`, `budgets` and
`requiredLandmarks` is **target → profile → defaults**. `checks` are merged
shallowly in the same order, so a target can disable one check without
restating the rest.

The repository ships three profiles:

| Profile | Target | Purpose |
| --- | --- | --- |
| `fixture` | `fixture` | Required local run: three pages, two viewports, mock API contract. |
| `broken` | `fixture-broken` | Deliberate failure demo: missing landmark, console error, overflow, axe violations, broken links. Exits `1`. |
| `live` | `live-site` | Optional live network run against `https://sifr.is-a.dev`. |

### Contract cases

```json
{
  "name": "health",
  "method": "GET",
  "path": "/api/health",
  "expectStatus": 200,
  "jsonBody": null,
  "headers": {},
  "assertions": [
    { "type": "json", "pointer": "/status", "equals": "ok" },
    { "type": "header", "name": "content-type", "equals": "application/json; charset=utf-8" },
    { "type": "bodyContains", "value": "1.0.0" }
  ]
}
```

Assertions support a RFC 6901 JSON pointer equality, an exact header match, and
a body substring. When an OpenAPI document is configured, operations not
covered by an explicit case are derived automatically, and JSON responses are
validated against the documented schema (a practical subset: `$ref`, `type`,
`required`, `properties`, `items`, `enum`, `const`, `nullable`, `allOf`,
`oneOf`, `anyOf`, `minimum`, `maximum`, `minItems`, `minLength`, `pattern`).
Only same-document `#/...` refs are resolved.

## Real output

### Fixture run

`bun run assay run --profile fixture` against the checked-in static site and
mock API:

```
target fixture
  / [desktop]
  /about.html [desktop]
  /docs.html [desktop]
  / [mobile]
  /about.html [mobile]
  /docs.html [mobile]
target fixture: pass

61 checks: 61 passed, 0 failed, 0 skipped; 7 pages; 5.86s
reports: /home/sifr/Workspaces/Sifr-Dev-Engineering-Renaissance/new-projects/assay/.assay/fixture/results.json, /home/sifr/Workspaces/Sifr-Dev-Engineering-Renaissance/new-projects/assay/.assay/fixture/junit.xml, /home/sifr/Workspaces/Sifr-Dev-Engineering-Renaissance/new-projects/assay/.assay/fixture/report.md
```

The seven pages are six browser page/viewport combinations plus one contract
page. Contract-only runs are smaller:

```
$ bun run assay contract --profile fixture --verbose
target fixture
target fixture: pass
PASS fixture (contract) [http] contract.health: GET /api/health -> 200 in 1ms
PASS fixture (contract) [http] contract.health.schema: response matches OpenAPI schema
PASS fixture (contract) [http] contract.health.assertion1: JSON pointer /status matches
PASS fixture (contract) [http] contract.health.assertion2: body contains "1.0.0"
PASS fixture (contract) [http] contract.openapi GET /api/items: GET /api/items -> 200 in 0ms
PASS fixture (contract) [http] contract.openapi GET /api/items.schema: response matches OpenAPI schema
PASS fixture (contract) [http] contract.openapi: OpenAPI document loaded; 1 operation derived

7 checks: 7 passed, 0 failed, 0 skipped; 1 pages; 0.01s
```

```
$ bun run assay links --profile fixture --verbose
target fixture
target fixture: pass
PASS fixture (crawl) [http] links: crawled 3 pages; no broken internal links

1 checks: 1 passed, 0 failed, 0 skipped; 1 pages; 0.01s
```

### Deliberate failures

The `broken` profile serves `fixtures/site/broken.html`, which contains one of
each defect. The command exits `1`:

```
$ bun run assay run --profile broken
target fixture-broken
  /broken.html [desktop]
target fixture-broken: fail
FAIL fixture-broken /broken.html [desktop] landmarks: missing required landmark: main
FAIL fixture-broken /broken.html [desktop] console: 1 console error
FAIL fixture-broken /broken.html [desktop] overflow: horizontal overflow of 332px (1612px content, 1280px viewport)
FAIL fixture-broken /broken.html [desktop] a11y: 2 accessibility violations across 2 nodes
FAIL fixture-broken /broken.html [desktop] links: 1 broken internal link, 1 missing fragment target

8 checks: 3 passed, 5 failed, 0 skipped; 1 pages; 0.99s
```

### Optional live run

`bun run assay:live` (equivalently, `bun run assay run --profile live`) against
`https://sifr.is-a.dev` on 2025-01-06. The target is marked `optional: true`,
and this run is not part of required CI:

```
target live-site
  / [desktop]
target live-site: fail
FAIL live-site / [desktop] a11y: 2 accessibility violations across 10 nodes
FAIL live-site / [desktop] vitals.lcp: LCP 11608ms exceeds budget 8000ms

8 checks: 6 passed, 2 failed, 0 skipped; 1 pages; 19.72s
```

The a11y failures are `aria-prohibited-attr` (6 nodes, mostly `span` elements
with `aria-label` under heading ids) and `color-contrast`. The live run found a
real problem, which is the point of the optional profile.

## Reports

Every check command writes three files to the report directory:

- `results.json` — the full `RunResult`, including per-check details, links,
  vitals and screenshot paths. Useful for custom dashboards.
- `junit.xml` — one test case per check, with target-level suites and escaped
  failure details. Suitable for CI test reporters.
- `report.md` — a human summary with target table, failures, skips, vitals and
  screenshot references.

Markdown excerpt from the fixture run:

```md
# Assay report: fixture

**61 checks: 61 passed, 0 failed, 0 skipped across 7 page checks and 1 targets.**

| Target | Status | Pages | Failed checks | Skipped checks | Duration |
| --- | --- | ---: | ---: | ---: | ---: |
| fixture | pass | 7 | 0 | 0 | 5.86s |
```

JUnit excerpt:

```xml
<testsuites name="assay" tests="61" failures="0" errors="0" skipped="0" time="5.913" timestamp="2025-01-06T23:56:27.620Z">
  <testsuite name="fixture" tests="61" failures="0" errors="0" skipped="0" time="5.860">
    <testcase name="(contract) [http] contract.health" classname="fixture" time="0.007"/>
    <testcase name="/ [desktop] title" classname="fixture" time="1.008"/>
    <testcase name="/ [desktop] a11y" classname="fixture" time="1.008"/>
```

`assay report --input <results.json>` re-renders JUnit and Markdown from a saved
JSON result without touching a browser.

Screenshots are written as full-page PNGs under
`screenshots/<target>/<viewport>/<path>.png`. Assay records the file paths but
never compares or inspects pixels; there is no visual-diff baseline.

## Tests and CI

```sh
bun run typecheck   # tsc --noEmit
bun test            # 58 tests across 8 files
```

The suite covers config defaults/validation/precedence, retry backoff and
non-retryable errors, report escaping/counts/round-trip, the static server
(routing, MIME types, traversal, mock endpoints), link normalization and
crawling, contract schema validation, CLI parsing, and an end-to-end Playwright
run against the fixture that asserts both a clean pass and every failure mode.

CI (`.github/workflows/ci.yml`) installs Bun 1.4.4 and Chromium, runs the
typecheck and test suite, then executes the `fixture`, `contract` and `links`
profiles and uploads `.assay` as an artifact. Network access is not required.

`.github/workflows/live.yml` is manual (`workflow_dispatch`) and optional: it
runs the live profile, uploads its report, and does not gate `main`. A live site
can legitimately fail its accessibility or LCP budget without breaking the
toolkit's CI.

## Repository layout

```
src/
  cli.ts            argument parsing, progress output, exit codes
  config.ts         Zod schema, profile resolution, precedence
  runner.ts         Playwright orchestration, retries, screenshots, reports
  report.ts         JUnit XML, Markdown and JSON rendering
  retry.ts          capped exponential backoff
  server.ts         Bun static server with inline mock routes
  types.ts          result model and summaries
  checks/
    page.ts         title, landmarks, console, overflow, vitals
    a11y.ts         axe-core injection and WCAG tags
    links.ts        link extraction, checking, BFS crawler
    contract.ts     HTTP cases, JSON pointers, OpenAPI subset
fixtures/site/      deterministic static site, including a broken page
fixtures/openapi.json
tests/              unit and end-to-end tests
assay.config.json   working config with fixture, broken and live profiles
```

## Limitations

- LCP and CLS are **lab** measurements from one Chromium load with no network
  or CPU throttling. They are useful as budgets, not as field data, and a live
  LCP can vary significantly between runs.
- axe-core automates only a subset of WCAG. Passing does not mean a page is
  accessible; it means the configured axe rules found no violations.
- Only Chromium is launched. There is no WebKit or Firefox matrix.
- Internal links are checked by HTTP. The crawler parses anchors with a regular
  expression and does not execute JavaScript-discovered links. External links
  are counted and listed but not fetched.
- Screenshots are captured, never diffed. There is no visual regression mode.
- The OpenAPI validator implements a practical JSON Schema subset, not the full
  specification. It handles JSON response bodies only.
- Contract cases are stateless single requests. There are no auth flows,
  fixtures, or request chaining.
- Targets run sequentially; pages within a target also run sequentially.
- Config is JSON only. There is no environment-variable interpolation or YAML.
- Retries apply to transient navigation/fetch failures. A deterministic check
  failure is not retried.

## License

MIT © 2026 Mohamed Salahi. See [LICENSE](LICENSE).
