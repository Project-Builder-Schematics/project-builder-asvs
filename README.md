# project-builder-asvs

Grades JavaScript and TypeScript code against [OWASP ASVS 5.0](https://owasp.org/www-project-application-security-verification-standard/). It has two parts, shipped separately:

- Evaluators (`evaluators/`), published to npm as `@pbuilder/asvs`: Project Builder evaluation schematics that parse the code and check it for one ASVS requirement each. They give the same result for the same code, so they can gate CI. The published `package.json` lists the requirements each evaluator covers in its `asvs` field.
- Agent skill (`skills/asvs-evaluate/`): tells an AI coding agent to run the evaluators, judge every requirement no evaluator covers by reading the code, and write a report in which every verdict says whether it comes from an evaluator (`cli`) or from the agent's judgment (`llm`).

The evaluators read JavaScript, TypeScript and JSX, plus Vue, EJS and Handlebars templates for unescaped HTML. On a project in another language they check nothing, and every verdict comes from the agent.

## Use

Run the evaluators without adding anything to the project (`builder` 0.48 or later):

```
builder validate --fetch --output=json @pbuilder/asvs --exclude='test/**'
```

It exits 6 when any finding is an error, and each finding names its ASVS requirement in `rule`. To keep the package in the project instead, `builder add @pbuilder/asvs` pins it, and `builder validate` then runs its evaluators with the project's own.

Install the skill for your agent:

```
npx skills add Project-Builder-Schematics/project-builder-asvs --agent <agent>
```

Then ask the agent to grade the project against ASVS. The skill's prerequisites and steps are in [`skills/asvs-evaluate/SKILL.md`](skills/asvs-evaluate/SKILL.md).

## Repository

| Path | What it holds |
|---|---|
| `evaluators/` | The `@pbuilder/asvs` package. `src/` is the workspace: `project-builder.json`, `controls.json` (requirements per evaluator), `lib/scan.ts` shared by the evaluators, and one folder per evaluator with its tests. |
| `skills/asvs-evaluate/` | The skill: `SKILL.md`, the scripts that collect CLI evidence and render the report, the report template and the ASVS 5.0 catalog. |
| `eval/` | Measurement: labelled, deliberately vulnerable apps (OWASP Juice Shop, NodeGoat, DVNA), adjudications and `measure.ts`. Results in `eval/RESULTS.md`. Not published. |
| `scripts/validate-release.ts` | Release check the publish workflow runs before `npm publish`. |

## Develop

```
cd evaluators
bun install
bun test             # each evaluator against an insecure and a secure sample
bun run typecheck
bun run build        # dist/, the package project-builder.json, and the asvs field in package.json
```

`bun test ./skills ./scripts ./eval` from the root runs the skill's, the release check's and the measurement's tests (`eval/` needs its own `bun install`).

To try a change against a project, point `builder` at the workspace and at the SDK the package installed:

```
builder validate --manifest <repo>/evaluators/src --sdk-root <repo>/evaluators/node_modules/@pbuilder/sdk --output=json default:weak-hash
```

`bun scripts/evidence.ts --pack <repo>/evaluators/src` in the skill does the same for every evaluator.

## Release

Publishing runs only from the Publish workflow, dispatched by hand on `main`, in the `npm` environment. It builds, tests and typechecks the package, runs `scripts/validate-release.ts`, then publishes with npm provenance through trusted publishing, so no npm token is stored. The release check requires:

- `evaluators/package.json` named `@pbuilder/asvs`, not private, pointing at this repository;
- a version whose `## <version>` heading is the top one in `evaluators/CHANGELOG.md`;
- no npm token, registry or tag override in the npm configuration;
- a version the registry does not have yet. For the first release, the package must not exist yet either.

## License

PolyForm Noncommercial 1.0.0 (`LICENSE.md`). Noncommercial use is free, including personal use and use by charities, schools, public research organizations and government institutions. Any other use needs a separate license from Project Builder Schematics.

`skills/asvs-evaluate/catalog/asvs-5.0.0.flat.json` is not under that license. It is the OWASP Application Security Verification Standard 5.0.0, © OWASP Foundation, licensed CC BY-SA 4.0, unchanged from the official release.
