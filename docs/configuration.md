# Configuration

**English** | [العربية](ar/configuration.md)

Assay reads one JSON file. The default path is `assay.config.json` in the
working directory; `--config <path>` selects another file. The schema is
versioned with `"version": 1` and validated with Zod. Unknown keys are rejected
at every level. The error message names the offending path, for example
`targets.0.retires: Unrecognized key`.

The checked-in [`assay.config.json`](../assay.config.json) is a complete working
example used by the repository's own runs.

## Top level

```json
{
  "version": 1,
  "defaults": {},
  "targets": [],
  "profiles": {}
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `version` | yes | Must be the number `1`. |
| `targets` | yes | At least one target. |
| `defaults` | no | Values used when a profile and target do not set them. |
| `profiles` | no | Named selections of targets with overrides. |
| `$schema` | no | Accepted for editor tooling and ignored by the runner. |

## Defaults

| Field | Default | Accepted range |
| --- | --- | --- |
| `timeoutMs` | `30000` | 1000 to 300000. Per navigation and per HTTP request. |
| `retries` | `1` | 0 to 10. Additional attempts after the first. |
| `retryDelayMs` | `500` | 0 to 30000. Base delay for exponential backoff. |
| `viewports` | desktop `1280x800`, mobile `390x844` | At least one viewport. |
| `checks` | all eight enabled | Any subset of the check flags. |
| `budgets` | `{ "lcpMs": 2500, "cls": 0.1 }` | `lcpMs` positive, at most 120000; `cls` from 0 to 10. |
| `links` | `{ "maxPages": 25, "maxDepth": 2, "concurrency": 4 }` | Pages 1 to 500, depth 0 to 10, concurrency 1 to 16. |
| `requiredLandmarks` | `["main"]` | At least one name or CSS selector. |
| `reportDir` | `.assay` | Resolved relative to the config file. |

A viewport needs `name` (1 to 40 characters), `width` (320 to 7680) and `height`
(240 to 4320). A path must start with `/` and must not contain spaces.

## Targets

```json
{
  "name": "app",
  "baseUrl": "https://app.example.com",
  "paths": ["/", "/pricing"],
  "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
  "checks": { "screenshot": false },
  "budgets": { "lcpMs": 3000, "cls": 0.05 },
  "retries": 2,
  "timeoutMs": 45000,
  "optional": false,
  "expectedTitle": "Example app",
  "requiredLandmarks": ["main", "nav"],
  "serve": { "root": "./site", "port": 0, "routes": [] },
  "contract": { "openapi": "./openapi.json", "cases": [] }
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `name` | yes | Slug matching `[a-zA-Z0-9][a-zA-Z0-9._-]*`, at most 60 characters. Unique in the file. |
| `baseUrl` | yes | Absolute URL. A trailing slash is removed after resolution. |
| `paths` | no | At least one path; defaults to `["/"]`. Duplicates are removed. |
| `viewports` | no | Overrides the profile and defaults. Names must be unique inside the target. |
| `checks` | no | Merged over the profile and default check flags. |
| `budgets` | no | Merged over the profile and default budgets. |
| `retries` | no | Overrides the profile and default retry count. |
| `timeoutMs` | no | Overrides the profile and default timeout. |
| `optional` | no | When `true`, an unreachable target is skipped instead of failed. Defaults to `false`. |
| `expectedTitle` | no | Exact title required by the `title` check. |
| `requiredLandmarks` | no | Replaces the default list for this target. |
| `serve` | no | Starts a local static server for this target. |
| `contract` | no | HTTP contract cases and an optional OpenAPI document. |

`serve` fields:

| Field | Default | Meaning |
| --- | --- | --- |
| `root` | required | Directory served by the built-in Bun server, resolved against the config file. |
| `port` | `0` | `0` picks an ephemeral port and rewrites `baseUrl`. A fixed port must match the port in `baseUrl`. |
| `routes` | `[]` | Inline mock responses checked before the file system. |

A route has `path`, `method` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`),
`status` (100 to 599), `body` or `json`, and optional `headers`. When `json` is
present it takes precedence over `body` and sets
`content-type: application/json; charset=utf-8`.

## Contract cases

```json
{
  "name": "health",
  "method": "GET",
  "path": "/api/health",
  "expectStatus": 200,
  "jsonBody": null,
  "headers": { "accept": "application/json" },
  "assertions": [
    { "type": "json", "pointer": "/status", "equals": "ok" },
    { "type": "header", "name": "content-type", "equals": "application/json; charset=utf-8" },
    { "type": "bodyContains", "value": "1.0.0" }
  ]
}
```

`name` is unique inside a target, `expectStatus` defaults to `200`, and
`assertions` defaults to an empty list. Assertion types:

| Type | Fields | Passes when |
| --- | --- | --- |
| `json` | `pointer`, `equals` | The RFC 6901 pointer resolves and its value is deeply equal. |
| `header` | `name`, `equals` | The response header equals the string exactly. |
| `bodyContains` | `value` | The response body text contains the substring. |

When `contract.openapi` is set, an operation that has no explicit case is
derived from the document, using the first declared 2xx status. Operations with
no declared 2xx status are not derived. JSON responses are validated against a
subset of JSON Schema: `$ref` within the same document, `type`, `required`,
`properties`, `items`, `enum`, `const`, `nullable`, `allOf`, `oneOf`, `anyOf`,
`minimum`, `maximum`, `minItems`, `minLength` and `pattern`. Unsupported keywords
are ignored.

## Profiles

```json
{
  "app": {
    "targets": ["app"],
    "reportDir": ".assay/app",
    "retries": 1,
    "timeoutMs": 30000,
    "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
    "checks": { "a11y": true },
    "budgets": { "lcpMs": 2500 },
    "requiredLandmarks": ["main"]
  }
}
```

A profile may set `targets` (at least one), `viewports`, `checks`, `budgets`,
`retries`, `timeoutMs`, `requiredLandmarks` and `reportDir`. References to
unknown targets are rejected. If `targets` is omitted, every target runs.

Resolution order:

- `viewports`, `retries`, `timeoutMs`, `budgets`, `requiredLandmarks`: target,
  then profile, then defaults.
- `checks`: shallow merge of defaults, profile and target, so a target can turn
  off one check without restating the others.
- `reportDir`: profile value if present, otherwise the default. `--out`
  overrides both and is resolved against the working directory.

The repository defines three profiles:

| Profile | Target | Purpose |
| --- | --- | --- |
| `fixture` | `fixture` | Local pass: three clean pages at two viewports, plus the mock API contract. |
| `broken` | `fixture-broken` | Deliberate fail: one page carrying each detectable defect. Exits `1`. |
| `live` | `live-site` | Optional network run against `https://sifr.is-a.dev`. |

## Commands and options

```
assay run       [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay a11y      [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay links     [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay contract  [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay report    --input <results.json> [--out <dir>]
assay --help | --version
```

| Option | Meaning |
| --- | --- |
| `--config <path>` | Config file. Defaults to `assay.config.json`. |
| `--profile <name>` | Profile to execute. Required when more than one profile is defined. |
| `--out <dir>` | Report directory, resolved against the working directory. Overrides `reportDir`. |
| `--input <path>` | Saved result for `assay report`. Defaults to `.assay/results.json`. |
| `--verbose` | Print passing checks as well as failures. |

`run` executes every enabled page check and any configured contract. `a11y` runs
only axe. `links` performs an HTTP crawl from the target base URL. `contract`
runs only contract cases. `report` renders a saved result without a browser.

Exit codes are part of the interface and are documented in
[exit-codes.md](exit-codes.md).

## Retries

`retries` counts additional attempts, so `1` means at most two attempts. The
delay before attempt `n + 1` is `retryDelayMs * 2^(n - 1)`, capped at 20 seconds.
Retries apply to transport failures: navigation timeouts and connection errors,
preflight failures, and contract request timeouts and connection errors. A
deterministic assertion failure is never retried.

## Example

```json
{
  "version": 1,
  "defaults": {
    "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
    "budgets": { "lcpMs": 2500, "cls": 0.1 }
  },
  "targets": [
    {
      "name": "preview",
      "baseUrl": "https://preview.example.com",
      "paths": ["/", "/pricing"],
      "requiredLandmarks": ["main", "nav"],
      "contract": {
        "cases": [
          {
            "name": "health",
            "method": "GET",
            "path": "/api/health",
            "expectStatus": 200,
            "assertions": [{ "type": "json", "pointer": "/status", "equals": "ok" }]
          }
        ]
      }
    }
  ],
  "profiles": {
    "preview": { "targets": ["preview"], "reportDir": ".assay/preview" }
  }
}
```
