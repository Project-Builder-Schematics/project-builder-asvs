---
name: asvs-evaluate
description: Grade a codebase against OWASP ASVS 5.0 at a chosen level. Runs the @pbuilder/asvs evaluators for the requirements they cover, judges the rest from the code, and writes a report where every verdict says whether it comes from an evaluator (cli) or from the agent's judgment (llm). Use when asked to evaluate, audit or grade an application against ASVS, or to check its security requirements.
---

# ASVS evaluation

You grade one codebase against OWASP ASVS 5.0. Deterministic evaluators from the npm package `@pbuilder/asvs` check some requirements. You judge the others by reading the code. The report must never blur the two: a reader decides how much to trust each verdict by its source.

Two generators of the same package do the mechanical work. `evidence` runs the evaluators and writes `evidence.json`. `report` combines it with your `judgments.json` and writes the report. You never write the report files yourself.

## Prerequisites

The only tool you need is the Project Builder CLI, `builder`, version 0.54 or later, on `PATH`. It downloads the package and the runtime it needs on the first run, so that run needs network access. Check with `builder --version`.

When `builder` is missing or older, stop and give the user the command for their system. Do not install it yourself.

- macOS or Linux: `brew install Project-Builder-Schematics/tap/pbuilder` (to upgrade: `brew upgrade pbuilder`)
- Windows: `scoop install pbuilder`

`builder` downloads the package from the npm registry that npm's configuration names, so a private registry or mirror works as it does for npm.

The evaluators read JavaScript, TypeScript, JSX and Vue, EJS and Handlebars templates. On a project in another language they check nothing: `evidence.json` marks every covered requirement `not-scanned`, and you judge all of them.

## Commands

Run every command from the project root. Each takes the package as `@pbuilder/asvs`, or `@pbuilder/asvs@<version>` to pin one.

```
builder execute --fetch @pbuilder/asvs:evidence
builder execute --fetch @pbuilder/asvs:report
```

`--fetch` downloads the package for the run and adds nothing to the project's dependencies. When the project has its own `project-builder.json`, `--fetch` is refused (`execute_fetch_manifest_conflict`). Then run `builder add @pbuilder/asvs` once, and use the same commands without `--fetch`, for example `builder execute @pbuilder/asvs:report`. Add `--output=json` to read the result as JSON.

## Step 1: Scope

The scope lives in `asvs.config.json` at the project root, so every run grades the same code. All fields are optional:

```json
{
  "level": 1,
  "include": ["src/**"],
  "exclude": ["test/**", "**/*.spec.ts", "scripts/**"],
  "output": "reports/asvs"
}
```

- `level`: 1, 2 or 3; level N grades every requirement at level N or below. 1 by default.
- `include`: globs of the code to grade. Empty means every file.
- `exclude`: globs to leave out, applied after `include`.
- `output`: where the generators read and write their files. `reports/asvs` by default.

`node_modules`, `dist`, `build`, `coverage`, `vendor`, `assets` and minified files are always skipped.

When the file exists, use it as it is. When it does not exist and the project holds code that should not be graded, such as tests, fixtures, seed data, tooling, infrastructure or a vendored copy, propose an `exclude` list to the user and ask before writing the file. Keep the code that runs in production in scope, front end included: ASVS has front-end requirements. When the user asked for a level, write it in the file.

For one run only, `--include=<glob>` and `--exclude=<glob>` add one glob each to the file's lists, for example `builder execute --fetch @pbuilder/asvs:evidence --include='src/api/**'`.

## Step 2: Evidence

```
builder execute --fetch @pbuilder/asvs:evidence
```

It writes `<output>/evidence.json`: `coverage` (requirements the evaluators cover, out of the level's total), `scanned` (code files in scope) and one entry per requirement of the level with its `status`:

| status | meaning | your job |
|---|---|---|
| `fail` | an evaluator found an error | check each finding and dismiss the ones that do not violate the requirement (Step 3); the requirement stays `fail` while any finding is left |
| `pass` | every evaluator covering it ran and found nothing | read the code for it: an evaluator checks only the patterns it knows, and it also passes when the scope has no code of its kind |
| `review` | only warnings: the evaluator needs context it cannot see | judge it, citing the findings |
| `error` | an evaluator could not run | report it; do not judge in its place |
| `not-scanned` | no file in scope is in a language the evaluators read | judge it like `uncovered` |
| `uncovered` | no evaluator covers it | judge it |

When every requirement is `error`, the setup is wrong, not the project: report the error to the user and stop.

You may also judge first and run the evidence afterwards, for example when you work through the requirements in parallel. Then judge every requirement of the level, taking the list from `catalog/asvs-5.0.0.flat.json` (each entry has `req_id`, `L`, `chapter_name` and `req_description`), and skip to Step 4: `report` runs `evidence` when `evidence.json` is missing.

## Step 3: Judgment

For each `pass`, `review`, `not-scanned` and `uncovered` requirement, read the requirement text and look for the code that implements or violates it. Work chapter by chapter so related code is read once.

When `<output>/judgments.json` exists from an earlier run, keep the judgments that still hold and judge only the rest. Keep a judgment when its `status` equals the requirement's `status` in the new `evidence.json` and none of the files it cites changed since `judgments.json` was written. `find . -newer <output>/judgments.json -type f -not -path '*/node_modules/*' -not -path '*/.git/*'` lists the changed files. Judge again a requirement that has no judgment, a judgment without `status`, a different `status` or a cited file that changed. A borderline requirement judged from scratch can get a different verdict on each run, so reuse keeps the verdicts of unchanged code stable. Judge every requirement again only when the user asks for it, and tell the user how many judgments you kept and how many you judged again.

Give one verdict:

- `fail`: you found code that violates it. Cite `path:line`.
- `pass`: you found the code that satisfies it. Cite `path:line`.
- `not-applicable`: the application has no such feature, for example no file upload. Say what you looked for.
- `cannot-determine`: it depends on runtime, deployment, configuration or process that the code does not show. Say what would settle it.

Add a `confidence` of `high`, `medium` or `low`.

A control the code should have and does not (no password policy check, no rate limit) is `fail`. A feature the application does not have at all is `not-applicable`. A requirement about documentation or deployment that the repository does not show is `cannot-determine`. These cases follow from those rules:

- A requirement scoped by a condition ("if reference tokens are used") is `not-applicable` when the application uses another mechanism. Name that mechanism and cite where it is set up.
- A requirement that something must be absent (no password hints, no secret questions) is `pass` when you read the flows where it would appear, such as registration and recovery, and it is not there. Cite those flows and say what you searched for. It is `not-applicable` only when those flows do not exist.
- A requirement about transport or infrastructure (TLS, HSTS, certificates) is judged from the code when the code configures it, for example a header it sets or a redirect to HTTPS. When only the deployment decides it, it is `cannot-determine`.
- A requirement covers the whole application. One route or call that violates it makes it `fail`, even when others comply. Cite the violation and mention the compliant ones in the rationale. A deviation that the requirement or the standard it relies on allows is not a violation, for example a client that only decodes an OIDC ID token it received straight from the token endpoint over TLS. Low impact does not change a `fail`; say it in `notes`.

Budget: a targeted search and the files it points to are enough for `medium`. Give `high` only after reading the whole flow from entry point to sink. For a requirement that spans every route or every object access (authorization, IDOR), a `pass` is `high` only when you checked every entry point; when you sample, a `pass` is at most `medium`, and the rationale says how many entry points you checked out of how many. A `fail` does not depend on the sample: one violation read from entry point to sink is `high`. A verdict without a citation is `cannot-determine`, never `pass`. Never run the project, install its dependencies or send its code anywhere.

Write your verdicts to `<output>/judgments.json`, keyed by requirement ID:

```json
{
  "V6.2.1": {
    "status": "uncovered",
    "verdict": "fail",
    "confidence": "high",
    "evidence": ["routes/register.ts:12 - stores the password with no length check"],
    "rationale": "Registration and password change both accept any length; read from the route to the model."
  },
  "V1.2.4": {
    "status": "fail",
    "verdict": "pass",
    "confidence": "high",
    "evidence": ["routes/search.ts:14 - binds the search term as a parameter"],
    "dismissed": [
      { "file": "migrations/**", "reason": "migrations; no request reaches them" },
      { "file": "routes/stats.ts", "line": 31, "reason": "the interpolated name is the constant TABLE, not input" }
    ]
  }
}
```

`verdict` is required. Copy the requirement's `status` from `evidence.json` into `status`: when the evaluators' result changes later, for example after a fix, the report leaves out your judgment as stale instead of letting it override the new result, and lists it so you judge it again. `confidence`, `evidence` (a list of `path:line - one line of explanation`), `rationale` and `notes` are optional. The report marks a citation of a file the scope leaves out, because the evaluators did not grade that file: cite one only when the code in scope depends on it, such as seed data the application loads at startup, and say so in the rationale. `not-applicable` and `cannot-determine` cite what supports them, such as the mechanism used instead; with nothing to cite, `evidence` is `[]` and the rationale says why. For an evaluator `fail`, check each finding. List the ones that do not violate the requirement in `dismissed`, each with its `file`, its `line` (leave `line` out to dismiss every finding in the file) and a `reason`. `file` may be a glob: `*` matches within one folder and `**` across folders, so `bin/migrations/**` dismisses every finding under that folder. While any finding is left, the requirement stays the evaluators' `fail` and your verdict is not used, so write `fail`. Once you dismiss every finding, your verdict becomes the requirement's: judge the rest of the code as for any other requirement. The report lists every dismissal with its reason, so dismiss a finding only when you read its code. The reason says why the code does not violate the requirement, for example that the interpolated value is a constant or that no request reaches the code. Low impact, a limited purpose such as scoring a challenge, or a path that is hard to reach does not make a finding compliant: keep the finding and say it in `notes`. For an evaluator `error`, only your `notes` reach the report. For an evaluator `pass`, your verdict replaces it only when it is `fail` or `not-applicable`: an evaluator passes when the scope has no code of its kind, such as no XML parser or no cookie, so judge `not-applicable` when the application has no such feature and say what you looked for. Write judgments only for requirements of the level, and keep all other files in the output directory untouched. Keep any scratch files there too, never in `/tmp` or elsewhere outside the project.

## Step 4: Report

```
builder execute --fetch @pbuilder/asvs:report
```

It writes `asvs-L<level>.json`, `asvs-L<level>.html` and `asvs-L<level>.md` to the output directory. It stops with a message naming the problem when `judgments.json` is not valid: an unknown requirement, an unknown verdict or confidence, a dismissal that matches no finding or has no reason, or invalid JSON. Fix the file and run it again. A requirement you did not judge is reported as `not-judged`; judge it and run `report` again. Pass `--refresh` to run the evaluators again when the code changed since `evidence.json` was written.

Both views group the requirements by the action they call for. The Markdown view also lists the candidates for the next evaluators, which are requirements no evaluator covers that you judged `fail` with high confidence, the evaluator misses, which are evaluator `pass` entries you judged `fail`, and every finding you dismissed with its reason.

Tell the user the totals by source and verdict, the main failures with their citations, any `error` or `not-judged` requirement, and the paths of the three report files.
