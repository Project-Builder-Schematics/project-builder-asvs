---
name: asvs-evaluate
description: Grade a codebase against OWASP ASVS 5.0 at a chosen level. Runs the pack's pbuilder evaluators for the requirements they cover, judges the rest from the code, and writes a report where every verdict says whether it comes from CLI evidence or from LLM judgment. Use when asked to evaluate, audit or grade an application against ASVS.
---

# ASVS evaluation

You grade one target codebase against OWASP ASVS 5.0. Some requirements are checked by deterministic evaluators (pbuilder evaluation schematics published as a package of their own). You judge the others by reading the code. The report must never blur the two: a reader decides how much to trust each verdict by its source.

Skill root: the directory that holds this file. The commands below run from it.

## Prerequisites

- The Project Builder CLI, `builder`, on `PATH`: version 0.48 or later for a published package, 0.37 or later for a package directory.
- `bun`, to run the scripts in `scripts/`.
- The evaluators' package, in one of two forms:
  - Published: its npm name, with an optional version. The script runs it with `builder validate --fetch`, which downloads it for the run and writes nothing to the target. It reads the ASVS requirements each evaluator covers from the `asvs` field of the package's `package.json` with `npm view`, so it also needs `npm` on `PATH` and an npm configuration that points `npm` at the same registry as `builder`.
  - A directory with `project-builder.json` and `controls.json`, which lists the requirements each evaluator covers: the pack's source directory, or the published package as `builder add` installed it, at `<cache>/npm/<package>/<version>/package`. The cache is `BUILDER_CACHE_DIR` when set, otherwise `~/Library/Caches/project-builder` on macOS and `$XDG_CACHE_HOME/project-builder` (or `~/.cache/project-builder`) on Linux. For an installed package, the script uses the SDK that `builder sync` linked beside it; for a source directory, `builder` needs an `@pbuilder/sdk` from `BUILDER_SDK_ROOT` or the package's `sdk.root`.
- A target written in JavaScript or TypeScript. The evaluators read nothing else.

Step 1 checks all of this before it grades anything. When it stops with a message that starts with `asvs:`, report the message to the user and stop. Never install anything to get past it.

## Inputs

- `library` or `pack`: the evaluators' published package, `@pbuilder/asvs[@<version>]`, or its directory. Give one, not both. A version range runs its lowest published version, the one `builder sync` would pick.
- `target`: the directory of the codebase to grade.
- `level`: ASVS level, 1 by default. Level N includes every requirement with `L` at most N.
- `exclude`: globs to leave out (vendored code, tests, frontend, fixtures). Ask when the target has code that should not be graded and the user named none.

## Step 1: CLI evidence

```
bun scripts/evidence.ts --library <library> --target <target> --level <level> --exclude '<glob>' ...
```

For a package directory, pass `--pack <pack>` in place of `--library <library>`. Repeat `--exclude` once per glob; each occurrence adds one. It prints JSON with `coverage` (requirements the evaluators cover, out of the level's total) and one entry per requirement with `status`:

| status | meaning | your job |
|---|---|---|
| `fail` | an evaluator found an error | keep it; read each finding and write a note (Step 3) when some look like false positives or sit in offline code such as migrations or scripts; never change the status |
| `pass` | every evaluator covering it ran and found nothing | keep the status, then read the code for it (Step 2): an evaluator checks only the patterns it knows |
| `review` | only warnings: the requirement depends on context the evaluator cannot see | judge it (Step 2), citing the findings |
| `error` | an evaluator could not run | report it; do not judge in its place |
| `not-scanned` | the target has no JS/TS file, so the evaluators read nothing | judge it (Step 2) like `uncovered`, and say in the report that the evaluators do not support the target's language |
| `uncovered` | no evaluator covers it | judge it (Step 2) |

A `fail` from the CLI is final. A `pass` from the CLI is final unless you cite code that violates the requirement: then the verdict is your `fail`, and the status stays `pass`. Your notes sit next to either, and you never change a status.

## Step 2: LLM judgment

For each `review` and `uncovered` requirement, and each `pass` from the CLI, read the requirement text and look for the code that implements or violates it. Work chapter by chapter so related code is read once.

Give one verdict:

- `fail`: you found code that violates it. Cite `path:line`.
- `pass`: you found the code that satisfies it. Cite `path:line`.
- `not-applicable`: the application has no such feature (for example no file upload). Say what you looked for.
- `cannot-determine`: it depends on runtime, deployment, configuration or process that the code does not show. Say what would settle it.

Add a `confidence` of `high`, `medium` or `low`.

A control the code should have and does not (no password policy check, no rate limit) is `fail`; a feature the application does not have at all is `not-applicable`. A requirement about documentation or deployment that the repository does not show is `cannot-determine`. The cases below follow from those rules:

- A requirement scoped by a condition ("if reference tokens are used") is `not-applicable` when the application uses another mechanism. Name that mechanism and cite where it is set up.
- A requirement that something must be absent (no password hints, no secret questions) is `pass` when you read the flows where it would appear, such as registration and recovery, and it is not there. Cite those flows and say what you searched for. It is `not-applicable` only when those flows do not exist.
- A requirement about transport or infrastructure (TLS, HSTS, certificates) is judged from the code when the code configures it, for example a header it sets or a redirect to HTTPS. When only the deployment decides it, it is `cannot-determine`.
- A requirement covers the whole application. One route or call that violates it makes it `fail`, even when others comply. Cite the violation and mention the compliant ones in the rationale. A violation is code that breaks what the requirement says. A deviation that the requirement or the standard it relies on allows is not a violation: for example, a client that only decodes an OIDC ID token it received straight from the token endpoint over TLS. Low impact does not change a `fail`; say it in `notes`.

Budget: a targeted search and the files it points to are enough for `medium`. Give `high` only after reading the whole flow from entry point to sink. For a requirement that spans every route or every object access (authorization, IDOR), a `pass` is `high` only when you checked every entry point; when you sample, a `pass` is at most `medium`, and the rationale says how many entry points you checked out of how many. A `fail` does not depend on the sample: one violation read from entry point to sink is `high`. A verdict without a citation is `cannot-determine`, never `pass`. Never run the target, install its dependencies or send its code anywhere.

## Step 3: Report

Write `asvs-L<level>.json` under `reports/<target-name>/` in the working directory, unless the user names another directory. It is the CLI report with every requirement carrying `verdict` and `source`. CLI entries keep their `status`, copy it into `verdict` and have `source: "cli"`. A CLI `pass` where you found no violation stays a CLI entry. One where you did becomes a judged entry with `verdict: "fail"`, and its `rationale` names what the evaluator does not check. Judged entries keep the CLI `status` (`review`, `uncovered`, or `pass` when you found a violation the evaluators missed) and add `verdict`, `source: "llm"`, `confidence`, `evidence` (list of `path:line - one line of explanation`) and `rationale`. Add a top-level `verdictTotals` keyed by source, then verdict. `not-applicable` and `cannot-determine` cite what you found that supports them, such as the mechanism used instead or the seed data that leaves the question open; with nothing to cite, `evidence` is `[]` and the rationale says why. Any entry may carry `notes`, one string, when you have something the verdict does not say, such as CLI findings that look like false positives or lie in offline code. Keep `target` as the CLI printed it.

The JSON is the only file you write. Then render the human views from it:

```
bun scripts/render.ts <path to asvs-L<level>.json>
```

It writes `asvs-L<level>.html` and `asvs-L<level>.md` next to the JSON. Both group the requirements by the action they call for. The Markdown view also lists the candidates for the next evaluators, which are requirements no evaluator covers that you judged `fail` with high confidence, and the evaluator misses, which are CLI `pass` entries you judged `fail`. Do not edit the rendered files; fix the JSON and render again.
