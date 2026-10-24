# Verification

**English** | [العربية](ar/verification.md)

This page records how Assay is checked and what the suite actually asserts. The
commands below are the same ones CI runs.

## Commands

```sh
bun run typecheck
bun run lint
bun test
```

Observed on the checked-in tree with Bun 1.4.5:

```text
$ bun run typecheck
$ tsc --noEmit

$ bun run lint
$ oxlint -D correctness src tests

$ bun test
bun test v1.4.5 (a7733435c)

 70 pass
 0 fail
 266 expect() calls
Ran 70 tests across 10 files. [5.50s]
```

`typecheck` runs `tsc --noEmit` with `strict`, `noUncheckedIndexedAccess` and
the Bun type definitions. `lint` runs oxlint with the `correctness` category
promoted to errors over `src` and `tests`. `test` runs Bun's test runner,
including the Playwright end-to-end tests.

The fixture tests need Chromium. If the browser cache is not in the default
location, set `PLAYWRIGHT_BROWSERS_PATH` before running the suite. The tests do
not need network access.

## Test inventory

| File | Tests | What it proves |
| --- | ---: | --- |
| `tests/config.test.ts` | 12 | Defaults, unknown-key rejection, path and URL validation, duplicate targets and viewports, profile selection, unknown target references, serve-port agreement, precedence order, unreadable and malformed config, and validation of the checked-in config. |
| `tests/retry.test.ts` | 7 | First-attempt success, transient retry, exhausted retries, non-retryable errors, custom predicates, capped exponential backoff, and invalid retry settings. |
| `tests/report.test.ts` | 8 | XML escaping, summary counts, JUnit root and suite counts, escaped failure bodies, skip and target-level cases, Markdown content, empty summaries, file writing, result validation and round-tripping. |
| `tests/server.test.ts` | 7 | Index serving, MIME types, `HEAD`, 404 without an index fallback, path traversal rejection, method rejection, inline JSON routes with headers, and a missing root. |
| `tests/links.test.ts` | 6 | Link normalization and scheme skipping, anchor extraction from HTML, reachable and missing URLs, crawl of a broken page, `maxPages`, and the concurrency limit of the pool. |
| `tests/contract.test.ts` | 8 | JSON pointer escaping, schema validation over types, required fields, refs, enum, nullable, anyOf and pattern, OpenAPI operation derivation, passing assertions and schemas, status/pointer/header mismatches, a missing document, and a target with no contract. |
| `tests/cli.test.ts` | 5 | Argument defaults, command and flag parsing, the default report input, help and version handling, and rejection of unknown commands, options and extra arguments. |
| `tests/page.test.ts` | 6 | Landmark name mapping, LCP/CLS budget failures, boundary passes, missing measurements, missing budgets, console error deduplication and warning handling. |
| `tests/cli-exit.test.ts` | 6 | Exit `0` for help and version, exit `2` for usage and configuration errors, exit `1` for a saved failed check, exit `1` for a failed target without checks, failure detection, and relative report paths. |
| `tests/fixtures.test.ts` | 5 | End-to-end browser runs described below. |

## Fixture matrix

All fixture files are served by the built-in Bun server from `fixtures/site`.
No request leaves the machine.

| Route | Content | Purpose |
| --- | --- | --- |
| `/` | Clean overview page, `main`, nav, footer, one external link, one fragment link into `/docs.html`, one button | Passes every check at desktop and mobile. |
| `/about.html` | Clean page with the same landmarks and nav | Second clean page. |
| `/docs.html` | Clean page with `id="commands"` and internal links | Target of the fragment link from `/`. |
| `/broken.html` | No `main`, low-contrast text, image without alt, a 1500px block, a console error, a link to `/missing-page.html`, a link to `#absent` | Fails landmarks, console, overflow, a11y and links. |
| `/api/health` | Inline JSON `{ "status": "ok", "version": "1.0.0" }` | Explicit contract case with pointer and body assertions. |
| `/api/items` | Inline JSON array of two items | Derived OpenAPI operation and schema validation. |
| `/missing-page.html` | Not present | Produces 404 for the link checks. |
| `/pixel.svg` | 16 by 16 SVG | Valid image response. |
| `fixtures/openapi.json` | Schemas for `/api/health` and `/api/items` | OpenAPI derivation and response validation. |

The clean profile runs three paths at two viewports plus one contract page, for
seven page results and 61 checks. The broken profile runs one path at one
viewport, for eight checks, of which five fail.

## End-to-end assertions

`tests/fixtures.test.ts` starts real servers and a real Chromium instance.

Clean run:

- Target status is `pass` and the profile produces three page results.
- `summary.failed` is `0` and `summary.pages` is `3`.
- The check ids include `title`, `landmarks`, `console`, `overflow`, `a11y`,
  `links`, `vitals.lcp`, `vitals.cls` and `screenshot`.
- The link check reports internal links reachable.
- LCP is a number greater than zero and below the 2500 ms budget; CLS is `0`.
- Each screenshot path starts with `screenshots/fixture/desktop/`, exists on
  disk and is larger than 1000 bytes.

Broken run:

- Target status is `fail` and the failing ids include `landmarks`, `console`,
  `overflow`, `a11y` and `links`.
- At least five checks fail.
- The a11y details contain at least one axe violation.
- The overflow message contains the measured excess.
- The link check reports a broken internal link, and its details count exactly
  one internal URL, so a same-page fragment is not refetched as a page.

Command-specific runs:

- `a11y` produces exactly one check per page, the a11y check, and it passes.
- `links` crawls at least three pages, every crawled page has status 200, and the
  crawl includes `/about.html`.
- An optional target pointed at `http://127.0.0.1:1` is skipped with the reason
  `optional target unreachable`, produces no pages, and contributes zero checks.

## CI

`.github/workflows/ci.yml` runs on every push to `main`, every pull request and
manual dispatch. It installs Bun 1.4.4, Node 22 and Chromium, then runs:

```sh
bun install --frozen-lockfile
bunx playwright install --with-deps chromium
bun run typecheck
bun run lint
bun test
bun run src/cli.ts run --profile fixture --out .assay/fixture
bun run src/cli.ts contract --profile fixture --out .assay/fixture-contract
bun run src/cli.ts links --profile fixture --out .assay/fixture-links
```

It uploads `.assay/` as an artifact for seven days, including hidden
directories. The job has no network dependency beyond dependency and browser
installation.

`.github/workflows/live.yml` is manual only. It runs the optional live profile
against `https://sifr.is-a.dev`, tolerates failure with `continue-on-error`, and
uploads the report. It does not gate `main`.

## Packaging

`npm pack --dry-run` is the check that the published surface stays small and
contains no repository-only material. The `files` list in `package.json` is a
whitelist, so the tarball contains exactly:

- `package.json`
- `LICENSE`
- `README.md` and `README.ar.md`
- `assets/brand/` (the product mark and Sifr lockup used by the READMEs)
- `src/` including the check modules

Tests, fixtures, the example config, `docs/`, the CI workflows and `tsconfig`
are absent. The CLI is installed from the tarball in a temporary consumer
project, then `assay --version`, `assay --help` and a browser run against the
fixture are executed from `node_modules/.bin/assay`. That proves the `bin`
entry, its shebang, the Playwright and axe-core dependencies, and the built-in
server all work outside the repository.

The exit-code contract is exercised by `tests/cli-exit.test.ts` and described in
[exit-codes.md](exit-codes.md).
