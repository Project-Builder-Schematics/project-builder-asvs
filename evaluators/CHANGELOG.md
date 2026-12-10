# Changelog

## 0.9.3

- An agent's `not-applicable` now replaces an evaluator `pass`, as `fail` already did. An evaluator also passes when the scope has no code of its kind, such as no XML parsing or no cookies, so its `pass` overstated what was checked. The asvs-evaluate skill tells the agent to judge `not-applicable` in that case and to say what it looked for.

## 0.9.2

- Accepts `@pbuilder/sdk` 0.38 as the peer dependency (`>=0.35.0 <0.39.0`). The package is built and tested against 0.38.0.

## 0.9.1

- Accepts `@pbuilder/sdk` 0.35, 0.36 and 0.37 as the peer dependency (`>=0.35.0 <0.38.0`). Before, `^0.35.0` allowed only 0.35.x, so npm reported a peer conflict next to SDK 0.36 or 0.37. The package is built and tested against 0.37.2.

## 0.9.0

- The evaluators read the `include` and `exclude` globs of `asvs.config.json` at the project root. `builder validate @pbuilder/asvs` now checks the same files as `report` without repeating the globs as flags. On OWASP Juice Shop v20.5.0, `validate` and the report's evidence now list the same 44 findings. In a project with an `asvs.config.json`, `validate` can therefore report fewer findings than before. An invalid `asvs.config.json` now makes the evaluators fail, as it already made `report` fail.

## 0.8.0

- A judgment in `judgments.json` can name the evaluator `status` it judged, copied from `evidence.json`. When the status has changed since, for example when a fix turns a `fail` into a `pass`, the report leaves the judgment out, so the evaluators' result stands, and marks the requirement as a stale judgment: a callout in the HTML report and a Stale judgments list in the Markdown report. A judgment without `status` is applied as before. The asvs-evaluate skill writes `status` for every judgment.
- The report marks a judgment's citation of a file that the `include` and `exclude` globs of `asvs.config.json` leave out of scope: `outside the configured scope` in the HTML and Markdown reports, and an `outOfScope` list on the requirement in `asvs-L<level>.json`. The skill asks the agent to cite such a file only when the code in scope depends on it.
- The asvs-evaluate skill says what a dismissal reason must show, that the code does not violate the requirement, and that low impact, a limited purpose or a hard-to-reach path is not a reason to dismiss a finding.
- `cookie-missing-secure` (V3.3.1) checks cookies set from browser code: `put` and `set` on a cookie store such as ngx-cookie, ngx-cookie-service or js-cookie (including ngx-cookie-service's positional `secure` argument), and `document.cookie` assignments written as text. Each one without Secure is a `fail`. HttpOnly is not checked there, since a script cannot set it.

## 0.7.1

- The report puts a requirement that is `not-judged` and has no evaluator finding in a new group, Not judged, apart from Investigate. Investigate keeps the requirements with evidence to look at: a `review` warning, an `error`, or a `not-judged` requirement with findings.
- The Markdown report's totals table has the `None` column that the HTML report has, so it counts the requirements nobody judged. Before, both its columns showed 0 for `not-judged`. The HTML column is now labelled `None` instead of `NONE`.
- The Markdown report shows a file and line once, with the number of findings on it, such as `lib/xml.ts:35 (2)`. Before, it repeated the same reference once per finding.
- `xml-external-entities` (V1.5.1) names the option or flag that enables external entities or DTDs in each message, so two findings on one line read apart.
- `dynamic-code-execution` (V1.3.2) says that the cited line is where an eval sandbox library is loaded, and asks to check every call that passes it input.

## 0.7.0

- `sql-interpolated-query` (V1.2.4) no longer flags a list of placeholders built by mapping every element to a constant and joining with a constant, such as `${ids.map(() => '?').join(', ')}`: only the list's length reaches the query text. A mapping that keeps the element, such as `.map((c) => c)`, and an array joined as it is are still flagged. The same rule applies wherever the evaluators check for a constant value, in `dynamic-code-execution` and `cookie-missing-secure`.

## 0.6.0

- Requires `@pbuilder/sdk` 0.35.0 or later within 0.35, as a peer dependency.
- Requires the Project Builder CLI 0.54.0 or later. The generators replace their output files with `create` and `conflict: "overwrite"`, which the engine reads from CLI 0.54.0 on; with an older CLI a second run fails because the files already exist.

## 0.5.0

- A dismissal's `file` in `judgments.json` can be a glob: `*` matches within one folder, `**` across folders and `?` one character. `bin/migrations/**` dismisses every finding under that folder in one entry.

## 0.4.0

- `judgments.json` accepts a `dismissed` list on a requirement the evaluators failed: each entry names a `file`, an optional `line` and a `reason`, and removes the matching findings. The requirement stays the evaluators' `fail` while a finding is left; once every finding is dismissed, the agent's verdict replaces it. The report shows the dismissed findings with their reasons, and `report` refuses a dismissal that matches no finding or has no reason.

## 0.3.0

- New generator `evidence`: runs every evaluator of the package on the project and writes `evidence.json` with a status per ASVS requirement of the configured level (`fail`, `review`, `pass`, `error`, `not-scanned` or `uncovered`). `builder execute @pbuilder/asvs:evidence` replaces the skill's `evidence.ts` script.
- New generator `report`: combines `evidence.json` with the agent's `judgments.json` into `asvs-L<level>.json`, `.html` and `.md` in the output directory. It runs `evidence` first when `evidence.json` is missing or with `--refresh`. Without `judgments.json`, every requirement the evaluators leave open is `not-judged`. It replaces the skill's `render.ts` script.
- An optional `asvs.config.json` at the project root sets the level (1 by default), the `include` and `exclude` globs and the output directory (`reports/asvs` by default). The `--include` and `--exclude` inputs add one glob each to the file's lists for a single run.
- The package carries the OWASP ASVS 5.0.0 catalog (`dist/lib/catalog/asvs-5.0.0.flat.json`), unchanged and under its own license, CC BY-SA 4.0.

## 0.2.0

- Requires `@pbuilder/sdk` 0.32.4 or later within 0.32, as a peer dependency.
- The evaluators read source files through the SDK's TypeScript and React dialects. They now also read `.mts` and `.cts` files.
- V11.4.1 and the code part of V3.2.2 use the dialect queries (`calls`, `assignments`, `getImports`, `jsxAttributes`). The other checks walk the syntax tree through the dialect's `inspect`, which follows a value held in a variable where the queries do not.
- A source file with a syntax error is skipped. The other files are still checked.
- Files under an `assets/` folder are skipped, like `vendor/` and `dist/`, because front-end projects keep bundled libraries there.

## 0.1.0

- Nine evaluation schematics for OWASP ASVS 5.0 Level 1, for JavaScript and TypeScript: V1.2.4 SQL built from non-constant values, V1.3.2 dynamic code execution, V1.5.1 XML external entities, V3.2.2 unsafe HTML sinks, V3.3.1 cookies without Secure, V3.4.2 CORS allowing any origin, V9.1.2 JWT algorithm allowlist, V11.4.1 weak hash functions, V14.2.1 secrets in query strings.
- The published `package.json` carries the coverage table in its `asvs` field.
