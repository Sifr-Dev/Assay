# Exit codes

**English** | [العربية](ar/exit-codes.md)

The exit code is the only result a shell or CI job needs to read. It is part of
Assay's public interface from 0.1 onward. Changing a code, or adding a new one,
is a breaking change.

| Code | Meaning | Typical causes |
| ---: | --- | --- |
| `0` | The command completed and nothing failed. | All checks passed. All targets were skipped. Help or version output. A saved result with no failures was re-rendered. |
| `1` | The command completed and a check or target failed. | A page violated a check, a contract case mismatched, a navigation failed, a static server could not start, or a saved result contains a failure. |
| `2` | Assay could not complete the command. | Unknown command or option, missing option value, unreadable or invalid config, unknown profile, a report input that is missing or is not an Assay result, a browser that could not launch, or an unhandled runtime error. |

## What counts as a failure

A run exits `1` when either condition is true:

- `summary.failed > 0`: at least one check has status `fail`.
- Any target has status `fail`, even if it produced no page checks. This covers
  a target whose local server could not start, or a target that failed before
  any page result existed.

A skipped target does not fail a run. This is deliberate: the optional live
profile is allowed to be unreachable without turning a required CI job red. A
skipped check (for example, no LCP entry was observed) does not fail a run
either. It remains visible in `report.md`, `junit.xml` and `results.json`.

`assay report` applies the same rule to the saved result, so a report rendered
from a failed run exits `1`. It does not re-execute checks.

## Why 2 is separate from 1

Code `1` means the tool worked and the subject under test did not. Code `2`
means the tool could not do its job: the configuration is wrong, the input is
unreadable, or the environment is broken. A CI job can therefore distinguish a
real page regression from a broken invocation. A wrapper script can retry a
`2` caused by a transient environment problem, while a `1` always needs a code
or content change.

## Process behaviour

`main` returns the code as an integer and the entry point calls
`process.exit(code)`. Every command path returns through that function. There is
no path that calls `process.exit` with a different value in normal operation.

If the process is killed by a signal, the shell reports `128 + signal number`
(130 for SIGINT, 143 for SIGTERM). That is shell behaviour, not part of the
contract above.

## Contract tests

`tests/cli-exit.test.ts` asserts the externally visible behaviour:

- `--help` and `--version` return `0`.
- Unknown commands, unknown options, unknown profiles and a missing report
  input return `2`.
- A saved passing result returns `0`.
- A saved result with a failed check returns `1`.
- A saved result with a failed target and no failed check returns `1`.
