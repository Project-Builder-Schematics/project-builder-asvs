# project-builder-asvs

Checks a JavaScript or TypeScript application against the [OWASP Application Security Verification Standard (ASVS) 5.0](https://owasp.org/www-project-application-security-verification-standard/) and writes a report that says, for each requirement, whether the application meets it, what to fix and how far to trust that verdict.

ASVS is a list of security requirements for web applications, grouped in three levels: level 1 is the minimum every application should meet, and levels 2 and 3 add requirements for applications that handle sensitive data. Level 1 has 70 requirements.

The verdicts come from two sources, and the report keeps them apart:

- **Evaluators (`cli`)**: programs that parse the code and check one requirement each. They give the same result for the same code, so they can gate CI. They cover 9 of the 70 level 1 requirements.
- **An AI coding agent (`llm`)**: judges every other requirement by reading the code, cites the lines it read, and gives a confidence. The agent skill in this repository tells it how.

Without an agent you get the evaluators' verdicts and every other requirement marked `not-judged`.

The agent can also dismiss an evaluator finding that does not violate the requirement, such as a query in a migration that no request reaches. Each dismissal names a file or a glob and gives a reason, and the report lists them all for a reviewer to check. A requirement stays failed while any finding is left.

## Install

You need the Project Builder CLI, `builder`, version 0.54 or later:

| System | Command |
|---|---|
| macOS, Linux | `brew install Project-Builder-Schematics/tap/pbuilder` |
| Windows | `scoop install pbuilder` |

`builder` downloads the evaluators package and the runtime it needs on its first run, so that run needs network access. It reads the npm registry from npm's configuration, so a private registry or mirror works as it does for npm.

## Quick start

From the root of the project to check:

```
builder execute --fetch @pbuilder/asvs:report
```

This runs the evaluators and writes the report to `reports/asvs/`:

| File | What it holds |
|---|---|
| `asvs-L1.html` | The report to read: requirements grouped by what to do (fix, confirm, investigate, check outside the code, not judged), each with its verdict, source and evidence. It loads nothing from the network. |
| `asvs-L1.md` | The same report in Markdown, plus the candidates for new evaluators. |
| `asvs-L1.json` | Every requirement with its verdict, source, evidence and findings, for tools. When they apply, a requirement also carries `dismissed` (the findings the agent dismissed, with reasons), `stale` (the evaluator status a stale judgment was written for) and `outOfScope` (its citations of files outside the configured scope). |
| `evidence.json` | What the evaluators found, before any judgment. |

`--fetch` runs the package without adding it to the project's dependencies. Pin a version with `@pbuilder/asvs@<version>:report`.

## Choose what to check

Put an `asvs.config.json` at the project root. Every field is optional:

```json
{
  "level": 1,
  "include": ["src/**"],
  "exclude": ["test/**", "**/*.spec.ts", "scripts/**"],
  "output": "reports/asvs"
}
```

| Field | Meaning | Default |
|---|---|---|
| `level` | ASVS level, 1, 2 or 3. Level N checks every requirement at level N or below. | `1` |
| `include` | Globs of the files to check. | every file |
| `exclude` | Globs of the files to leave out, applied after `include`. | none |
| `output` | Directory the report and its inputs are written to. | `reports/asvs` |

`node_modules`, `dist`, `build`, `coverage`, `vendor`, `assets` and minified files are always skipped.

To narrow one run without editing the file, `--include` and `--exclude` add one glob each to the file's lists:

```
builder execute --fetch @pbuilder/asvs:report --refresh --exclude='legacy/**'
```

## Grade every requirement with an AI agent

Install the skill for your agent (Claude Code, Codex, Cursor and others; `npx` comes with Node.js):

```
npx skills add Project-Builder-Schematics/project-builder-asvs --agent <agent>
```

Then ask the agent to "grade this project against OWASP ASVS level 1". The skill has it:

1. Agree the scope with you and write `asvs.config.json`, unless the file exists.
2. Run `builder execute --fetch @pbuilder/asvs:evidence` to collect the evaluators' findings.
3. Judge every requirement the evaluators leave open by reading the code, and write its verdicts to `reports/asvs/judgments.json`. On a later run it keeps each judgment whose evaluator status and cited files have not changed, and judges only the rest, so unchanged code keeps its verdicts.
4. Run `builder execute --fetch @pbuilder/asvs:report`, which combines both into the report.

The agent never runs the application, installs its dependencies or sends its code anywhere. Its steps and rules are in [`skills/asvs-evaluate/SKILL.md`](skills/asvs-evaluate/SKILL.md).

You can also write `judgments.json` yourself or with another tool. Its format is in the skill, under Step 3. A judgment that names the evaluator `status` it judged is left out once that status changes, so a fix shows up in the next report without editing the file.

## Use in CI

To fail a build on what the evaluators find, run them with `builder validate`:

```
builder validate --fetch @pbuilder/asvs --exclude='test/**'
```

It exits 0 when no finding is an error and 6 when one is, and prints each finding with its ASVS requirement in `rule`. Add `--output=json` for machine-readable output. The evaluators read the `include` and `exclude` globs of `asvs.config.json` at the project root, so `validate` checks the same files as the report. `--include` and `--exclude` narrow that scope further for one run, one glob per flag. `validate` does not use the file's `level`: it reports every finding the evaluators make.

To keep the HTML report as a build artifact, run `builder execute --fetch @pbuilder/asvs:report` in the same job and upload `reports/asvs/`.

## When the project already uses Project Builder

`--fetch` is refused in a project that has its own `project-builder.json` (`execute_fetch_manifest_conflict`). Declare the package once instead:

```
builder add @pbuilder/asvs
builder execute @pbuilder/asvs:report
builder validate
```

`builder validate` then runs the package's evaluators with the project's own.

## What the evaluators check

| Requirement | Evaluator | Checks for |
|---|---|---|
| V1.2.4 | `sql-interpolated-query` | SQL or NoSQL queries built from values that are not constants |
| V1.3.2 | `dynamic-code-execution` | `eval`, `new Function` and `vm` running code that is not a fixed literal |
| V1.5.1 | `xml-external-entities` | XML parsers that load external entities |
| V3.2.2 | `unsafe-html-sink` | values rendered as HTML instead of text, in code and in Vue, EJS and Handlebars templates |
| V3.3.1 | `cookie-missing-secure` | cookies set without `Secure` or a `__Host-`/`__Secure-` prefix |
| V3.4.2 | `cors-any-origin` | CORS that allows or reflects any origin |
| V9.1.2 | `jwt-algorithm-allowlist` | JWT verification that does not pin the accepted algorithms |
| V11.4.1 | `weak-hash` | MD4, MD5 and SHA-1 |
| V14.2.1 | `secrets-in-query` | passwords, tokens or API keys read from the query string |

They read JavaScript, TypeScript, JSX and Vue, EJS and Handlebars templates. On a project in another language they check nothing, and every verdict comes from the agent. An evaluator checks the patterns it knows, so its `pass` means it found none of them, not that the requirement is met; the skill has the agent read the code for those too.

## Repository

| Path | What it holds |
|---|---|
| `evaluators/` | The `@pbuilder/asvs` package. `src/` is the workspace: `project-builder.json`, `controls.json` (requirements per evaluator), one folder per evaluator with its tests, the `evidence` and `report` generators, and `lib/` with the shared code and the ASVS catalog. |
| `skills/asvs-evaluate/` | The agent skill: `SKILL.md` and the ASVS 5.0 catalog. |
| `eval/` | Measurement: labelled, deliberately vulnerable apps (OWASP Juice Shop, NodeGoat, DVNA), adjudications and `measure.ts`. Results in `eval/RESULTS.md`. Not published. |
| `scripts/validate-release.ts` | Release check the publish workflow runs before `npm publish`. |

## Develop

```
cd evaluators
bun install
bun test             # each evaluator against insecure and secure samples, and the generators
bun run typecheck
bun run build        # dist/, the package project-builder.json, and the asvs field in package.json
```

`bun test ./scripts ./eval` from the root runs the release check's and the measurement's tests (`eval/` needs its own `bun install`).

To try a change against a project, point `builder` at the workspace and at the SDK the package installed:

```
builder validate --manifest <repo>/evaluators/src --sdk-root <repo>/evaluators/node_modules/@pbuilder/sdk --output=json default:weak-hash
builder execute --manifest <repo>/evaluators/src --sdk-root <repo>/evaluators/node_modules/@pbuilder/sdk default:report
```

`execute` with `--sdk-root` links the SDK into the project at `node_modules/@pbuilder/sdk`; delete the link when you are done.

## Release

Releases run from the Publish workflow, dispatched by hand on `main`, in the `npm` environment: `gh workflow run publish.yml --ref main`. The first version, 0.6.0, was published by hand, without provenance, because npm accepts a trusted publisher only for a package that already exists. It builds, tests and typechecks the package, runs `scripts/validate-release.ts`, then publishes with npm provenance through trusted publishing, so no npm token is stored. The release check requires:

- `evaluators/package.json` named `@pbuilder/asvs`, not private, pointing at this repository;
- a version whose `## <version>` heading is the top one in `evaluators/CHANGELOG.md`;
- no npm token, registry or tag override in the npm configuration;
- a version the registry does not have yet.

To release, raise the version in `evaluators/package.json`, add its `## <version>` section at the top of `evaluators/CHANGELOG.md`, merge to `main`, then dispatch the workflow.

## License

PolyForm Noncommercial 1.0.0 (`LICENSE.md`). Noncommercial use is free, including personal use and use by charities, schools, public research organizations and government institutions. Any other use needs a separate license from Project Builder Schematics.

The ASVS catalog, `skills/asvs-evaluate/catalog/asvs-5.0.0.flat.json` and its copy in `evaluators/src/lib/catalog/`, is not under that license. It is the OWASP Application Security Verification Standard 5.0.0, © OWASP Foundation, licensed CC BY-SA 4.0, unchanged from the official release.
