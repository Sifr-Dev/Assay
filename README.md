<p align="center"><img src="assets/brand/product.svg" alt="Assay" width="64" height="64"></p>

# Assay

[![CI](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml/badge.svg)](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**English** | [العربية](README.ar.md)

Assay is a command line browser check suite. You give it a list of URLs and a
JSON configuration; it opens each page in Chromium, runs the enabled checks,
writes machine-readable reports, and exits with a code your CI can act on. It
can serve a local static fixture and mock API itself, so the same checks run
without network access during development.

The checks cover the things a unit test cannot see: the rendered document
title, landmark structure, console errors, horizontal overflow at real viewport
widths, axe-core WCAG rules, internal link targets, lab LCP and CLS budgets, a
full-page screenshot, and HTTP API contracts including OpenAPI response
schemas.

Assay is for maintainers who want one deterministic gate for page structure,
accessibility regressions and broken routes, with JUnit output that drops into
an existing CI test viewer. It is not a monitoring service and it does not keep
history; every run is a file on disk.

## Requirements

- [Bun](https://bun.sh) 1.2 or newer. The CLI and the fixture server use Bun
  APIs directly. The repository and the test suite are developed on Bun 1.4.
- Chromium for Playwright. Assay launches Chromium through the `playwright`
  package.
- Node is not required at runtime.

## Install

```sh
bunx @sifr-dev/assay --help
```

Or install it globally:

```sh
bun add -g @sifr-dev/assay
assay --help
```

### Work from the repository

```sh
git clone https://github.com/Sifr-Dev/Assay.git
cd Assay
bun install
bunx playwright install chromium
```

There is no build step. Bun runs the TypeScript sources directly, and the `bin`
entry points at `src/cli.ts`.

## Quick start

The repository ships a clean fixture site and a broken page. The `fixture`
profile starts a local static server on an ephemeral port, serves the clean
pages at desktop and mobile viewports, and exercises two inline mock API routes
through the contract runner.

```sh
bun run assay run --profile fixture
```

```text
$ bun run assay run --profile fixture
$ bun run src/cli.ts run --profile fixture
target fixture
  / [desktop]
  /about.html [desktop]
  /docs.html [desktop]
  / [mobile]
  /about.html [mobile]
  /docs.html [mobile]
target fixture: pass

61 checks: 61 passed, 0 failed, 0 skipped; 7 pages; 6.05s
reports: .assay/fixture/results.json, .assay/fixture/junit.xml, .assay/fixture/report.md
```

The run exits `0`. The three report files are written under
`.assay/fixture/`. The same fixture can be checked one surface at a time:

```sh
bun run assay a11y --profile fixture
bun run assay links --profile fixture
bun run assay contract --profile fixture
```

The `broken` profile serves one page that contains a missing landmark, a console
error, horizontal overflow, two axe violations, a broken internal link and a
missing fragment target. It exits `1`:

```text
$ bun run assay run --profile broken
$ bun run src/cli.ts run --profile broken
target fixture-broken
  /broken.html [desktop]
target fixture-broken: fail
FAIL fixture-broken /broken.html [desktop] landmarks: missing required landmark: main
FAIL fixture-broken /broken.html [desktop] console: 1 console error
FAIL fixture-broken /broken.html [desktop] overflow: horizontal overflow of 332px (1612px content, 1280px viewport)
FAIL fixture-broken /broken.html [desktop] a11y: 2 accessibility violations across 2 nodes
FAIL fixture-broken /broken.html [desktop] links: 1 broken internal link, 1 missing fragment target

8 checks: 3 passed, 5 failed, 0 skipped; 1 page; 1.06s
reports: .assay/broken/results.json, .assay/broken/junit.xml, .assay/broken/report.md
error: script "assay" exited with code 1
```

`assay report --input <results.json> --out <dir>` re-renders the reports from a
saved result without starting a browser.

## Commands

```
assay run       [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay a11y      [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay links     [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay contract  [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay report    --input <results.json> [--out <dir>]
assay --help | --version
```

| Command | What it does |
| --- | --- |
| `run` | Runs every enabled page check and any configured contract. |
| `a11y` | Runs only the axe-core accessibility check. |
| `links` | Crawls same-origin anchors over HTTP and reports non-success responses. |
| `contract` | Runs only the configured HTTP and OpenAPI contract cases. |
| `report` | Renders JUnit, JSON and Markdown from a saved result. |

Targets run sequentially and pages run sequentially. The link crawler checks up
to four URLs at a time by default.

## Check catalogue

Each check has a stable id. A check fails only for the conditions below; its
pass, fail or skip is recorded in all three report formats.

### `title`

Asserts that `document.title` is not empty after trimming. When the target sets
`expectedTitle`, the trimmed title must match it exactly. The check does not
inspect meta tags, title length, or whether titles are unique across pages.

### `landmarks`

Asserts that every entry in `requiredLandmarks` matches at least one element.
The default list is `["main"]`. Known names map to semantic elements and ARIA
roles:

| Name | Selector |
| --- | --- |
| `main` | `main, [role="main"]` |
| `nav` | `nav, [role="navigation"]` |
| `header` | `header, [role="banner"]` |
| `footer` | `footer, [role="contentinfo"]` |
| `aside` | `aside, [role="complementary"]` |
| `form` | `form, [role="form"]` |
| `search` | `[role="search"]` |

Any other value is used as a raw CSS selector. The check counts matches and
fails when a required landmark has zero. It does not validate landmark order,
accessible names, nesting, or whether a `main` is unique.

### `console`

Asserts that the page logged no console message of type `error` and threw no
uncaught exception between context creation and the end of the settle window.
Console warnings are recorded in the check details and do not fail it. Failed
network requests and 404 subresources are not failures on their own; they fail
only when the page also reports them through the console.

### `overflow`

Asserts that the document has no horizontal overflow at the current viewport.
The check compares the larger of `documentElement.scrollWidth` and
`body.scrollWidth` with the larger of `documentElement.clientWidth` and
`window.innerWidth`. A difference above one pixel fails, and the message reports
the content width, viewport width and excess. It does not name the offending
element, and it does not check vertical overflow or scrollable sub-containers.

### `a11y`

Injects axe-core 4.14.1 into the page and runs it with the tags `wcag2a`,
`wcag2aa`, `wcag21a` and `wcag21aa`. Any violation fails the check. The details
record the rule id, impact, help text, help URL, node count and the first ten
node targets for each violation, plus the count of incomplete results and
passing rules. Incomplete results do not fail the check. Passing proves that the
configured automated rules found nothing, not that the page is accessible.

### `links`

Extracts every `a[href]` in the rendered DOM. Empty `href` values, `#`-only
links, `mailto:`, `tel:`, `javascript:`, `data:`, `sms:` and `blob:` are ignored.
Links to the target origin are deduplicated and requested with `HEAD`; a `403`,
`405` or `501` response is retried once with `GET`. A final status from 200 to
399 passes. Same-page fragment targets are checked with `getElementById` and
fail when the id is absent. External links are counted and listed in details but
are not fetched. Links created only after a user interaction are not seen
because the check does not click or run interactions.

### `links` command

The standalone `links` command performs a breadth-first HTTP crawl from the
target base URL. It parses anchors with a regular expression from HTML responses,
follows same-origin links up to `maxPages` (default 25) and `maxDepth` (default
2), and reports every crawled URL whose status is missing or 400 and above. It
does not execute JavaScript, so client-rendered routes are invisible to it.
External links are counted and not fetched.

### `vitals.lcp` and `vitals.cls`

An init script registers buffered observers for Largest Contentful Paint and
layout shifts. After load, a capped `networkidle` wait, two animation frames and
200 ms, the runner reads both values once.

- `vitals.lcp` fails when LCP exceeds `budgets.lcpMs` (default 2500 ms). If no
  LCP entry was observed, the check is skipped, not passed.
- `vitals.cls` fails when the sum of layout shifts without recent input exceeds
  `budgets.cls` (default 0.1).

Both are lab measurements from one Chromium load with no network or CPU
throttling. They are useful as regression budgets, not as field performance
data.

### `screenshot`

Captures a full-page PNG to
`screenshots/<target>/<viewport>/<path>.png` under the report directory and
records the relative path in `results.json`. The check fails only when the
capture or the write fails. Assay never compares the image with a baseline and
never reads pixels, so there is no visual regression mode.

### `contract.<case>`

Runs one HTTP request per case. The status must equal `expectStatus` (default
200). Each assertion becomes its own check:

- `json` resolves an RFC 6901 pointer and requires deep equality.
- `header` requires an exact header value.
- `bodyContains` requires a substring in the response text.

When `contract.openapi` is set, operations not covered by an explicit case are
derived with their first declared 2xx status, and JSON responses are validated
against the implemented JSON Schema subset. A missing or unreadable OpenAPI file
fails the contract. Cases are stateless and do not share cookies or request
state.

### `navigation`

This id appears only when `page.goto` fails after retries. It records the
navigation error and fails the page. It is not configurable.

## Reports

Every check command writes three files:

- `results.json`: the full `RunResult`, including per-check details, links,
  vitals and screenshot paths.
- `junit.xml`: one test case per check, grouped by target, with escaped failure
  details. A target that produced no pages gets one target-level test case.
- `report.md`: a human summary with the target table, failures, skips, vitals
  and screenshot references.

`assay report --input <results.json>` validates the saved structure and renders
the same three files without a browser. Report paths are printed relative to the
working directory when they are inside it, and absolute otherwise.

## Exit codes

| Code | Meaning |
| ---: | --- |
| `0` | The command completed and no check or target failed. Skips do not fail a run. |
| `1` | At least one check failed, or a target failed without producing checks. |
| `2` | Usage, configuration, input, browser or other runtime error. |

The full contract, including what a skipped target does and which tests enforce
each code, is in
[the exit-code contract](https://github.com/Sifr-Dev/Assay/blob/main/docs/exit-codes.md).

## What it does not do

- No visual regression and no pixel comparison. Screenshots are captured for a
  human to inspect and are never diffed.
- No Lighthouse score, no performance profiling, no field data, no throttling.
  The only performance signals are one lab LCP value and one lab CLS value per
  page load.
- No Firefox or WebKit. Only Chromium is launched.
- No external link checking, no JavaScript-rendered link discovery, and no
  multi-step browser journeys. Each page is loaded once per viewport.
- No authenticated API flows, no fixtures shared between contract cases, and no
  request chaining.
- No hosted dashboard, run history, trend graphs or notifications. Reports are
  files.
- No YAML, environment interpolation or secret expansion in the config. JSON
  only.
- No parallel execution of targets or pages. Only the HTTP link checks use a
  bounded concurrency pool.

## Documentation

- [Configuration](https://github.com/Sifr-Dev/Assay/blob/main/docs/configuration.md): every field, default and precedence rule.
- [Architecture](https://github.com/Sifr-Dev/Assay/blob/main/docs/architecture.md): process, driver and check lifecycle, and the reporting model.
- [Verification](https://github.com/Sifr-Dev/Assay/blob/main/docs/verification.md): the test suite, the fixture matrix and the CI commands.
- [Limits](https://github.com/Sifr-Dev/Assay/blob/main/docs/limits.md): browser matrix, flakiness, axe-core coverage and other boundaries.
- [Exit codes](https://github.com/Sifr-Dev/Assay/blob/main/docs/exit-codes.md): the complete exit-code contract.
- [Arabic documentation](https://github.com/Sifr-Dev/Assay/blob/main/docs/ar/): the same deep documents in Arabic.

## Repository layout

```
assets/brand/       product mark and Sifr lockup used by both READMEs
docs/               configuration, architecture, verification, limits, exit codes
fixtures/site/      deterministic static site, including one broken page
fixtures/openapi.json
src/
  cli.ts            argument parsing, output, exit codes
  config.ts         Zod schema and profile resolution
  runner.ts         Playwright orchestration, retries, screenshots
  report.ts         JUnit, Markdown and JSON rendering
  retry.ts          capped exponential backoff
  server.ts         Bun static server with inline mock routes
  types.ts          result model and summaries
  checks/
    page.ts         title, landmarks, console, overflow, vitals
    a11y.ts         axe-core injection and WCAG tags
    links.ts        link extraction, HTTP checks, crawler
    contract.ts     HTTP cases, JSON pointers, OpenAPI subset
tests/              unit and end-to-end tests
assay.config.json   working config with fixture, broken and live profiles
```

<p align="center"><picture><source media="(prefers-color-scheme: light)" srcset="assets/brand/lockup-horizontal-light.svg"><img src="assets/brand/lockup-horizontal-dark.svg" alt="Sifr" width="240"></picture><br><sub><a href="https://sifr.is-a.dev/p/assay/">Assay</a> · part of <a href="https://sifr.is-a.dev">Sifr</a> · <a href="assets/brand/README.md">Brand assets</a></sub></p>

## License

MIT (c) 2026 Mohamed Salahy. See [LICENSE](LICENSE).
