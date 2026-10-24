# Limits

**English** | [العربية](ar/limits.md)

Assay is deliberately narrow. This page records the boundaries that matter when
you put it in CI, so a passing run is not read as a stronger claim than it is.

## Browser matrix

Assay launches Chromium only, through `playwright` 1.65.1. There is no WebKit or
Firefox path, and no browser selection in the config. The Chromium build is the
one installed by `bunx playwright install chromium` for that Playwright version.

Each page runs in a fresh context with a viewport width and height. That is the
whole device model: no `isMobile`, touch emulation, device scale factor, custom
user agent, geolocation, locale, timezone, color scheme or reduced-motion
override. A "mobile" viewport in the config is a 390 by 844 window, not a phone.

`ignoreHTTPSErrors` is enabled, so an expired or self-signed certificate does
not fail a page load. The tool does not proxy requests on its own; any proxy
must come from the environment Bun already honours.

## Timing and flakiness

The runner waits for `load`, then for `networkidle` for at most five seconds,
then two animation frames and 200 ms. Content that arrives after that window is
not seen. Pages with long polling, streaming, or animations that start after
load can produce different results between runs.

LCP and CLS are single lab samples from one load, with no CPU or network
throttling. They move with machine load, font loading and cache state. Treat the
default budgets as regression gates with headroom, not as targets. A missing LCP
entry is a skip, so a page can pass a run without an LCP measurement; check the
`vitals.lcp` status if that matters.

Navigation is retried by default once, with a 500 ms base delay and capped
exponential backoff. Retries reduce transient CI failures but can also hide a
flaky origin. Set `retries` to `0` when you want a single attempt. Contract
requests and the optional-target preflight use the same retry helper. A
deterministic assertion never retries.

The fixture server binds to `127.0.0.1` and uses an ephemeral port when
`serve.port` is `0`, so parallel jobs do not collide. Fixed ports can collide
with another process and fail the target.

Screenshots are full-page PNGs and grow with page height. A large site with
screenshots enabled at several viewports can produce a large `.assay` directory.
CI artifacts should have a retention limit.

## axe-core coverage

Assay runs axe-core 4.14.1 with exactly four tags: `wcag2a`, `wcag2aa`,
`wcag21a`, `wcag21aa`. WCAG 2.2 rules, best-practice rules and experimental
rules are not run.

Only violations fail. The `incomplete` list is stored in the check details and
counted, but an incomplete rule can be a real problem that needs manual review.
Passing the check means the automated rules found no violation in the rendered
document at that viewport. It does not cover keyboard order, focus visibility
during interaction, screen reader announcements, reading order, cognitive load,
or content that appears only after a user action.

Color contrast is evaluated against the rendered colors. Font smoothing,
opacity, background images and overlapping elements can make the result differ
from a manual inspection.

## Links

Two different mechanisms exist and they do not have the same reach.

The per-page `links` check reads the rendered DOM, so links inserted by
JavaScript before the settle window are included. It fetches same-origin targets
with `HEAD`, falling back to `GET` on `403`, `405` or `501`. A server that
answers `HEAD` incorrectly can produce a false result. Redirects are followed.
External links are listed but never fetched.

The `links` command crawls HTML with a regular expression and does not execute
JavaScript. Client-rendered routes are invisible to it. It stops at `maxPages`
and `maxDepth`, so a large site is partially checked by design.

Fragment checks use `getElementById` only. Legacy `<a name="...">` targets are
reported missing. Fragment checks run for links that point at the page currently
loaded; a fragment on another page is not verified.

No cookies, headers or authentication are shared with the browser or between
link requests. A private route will report its unauthenticated status.

## Contracts

The OpenAPI validator implements a practical subset, not the specification. It
resolves same-document `#/...` references and understands `type`, `required`,
`properties`, `items`, `enum`, `const`, `nullable`, `allOf`, `oneOf`, `anyOf`,
`minimum`, `maximum`, `minItems`, `minLength` and `pattern`. Other keywords are
ignored. It validates JSON response bodies only, never request bodies, headers
or parameters. A schema wrapped in an unsupported composition can therefore pass
when a full validator would fail.

Operation derivation uses the first declared 2xx status and does not build
request bodies from parameters. Cases are single, stateless requests. There are
no authentication flows, shared fixtures, setup steps, teardown steps or request
chaining.

## Execution model

Targets run one after another, and pages inside a target run one after another.
The only concurrency is inside the standalone link crawl and inside per-page
link checking, both bounded by `links.concurrency` (default 4). There is no
sharding, worker pool or distributed mode. A profile is limited by one Chromium
instance and the time taken by its slowest page.

The config is JSON only. There is no YAML parser, no environment substitution,
no secret expansion and no include mechanism. Values that differ per environment
must be generated into the file before the run.

## Reporting

Reports are files, not history. Assay does not store previous runs, compute
trends, or compare current output with an earlier artifact. JUnit has one test
case per check; a dashboard that expects one case per page must group by the
case name or the target classname. Screenshots are paths in JSON, not embedded
images.

There is no visual diff, no pixel comparison, no DOM snapshot comparison and no
image analysis. The screenshot check only proves that a PNG was written.

## Security

Assay is not a security scanner. It does not test authorization, injection,
TLS configuration, headers such as CSP, dependency vulnerabilities, or secret
exposure. `ignoreHTTPSErrors` means certificate problems are intentionally out
of scope for a check run.
