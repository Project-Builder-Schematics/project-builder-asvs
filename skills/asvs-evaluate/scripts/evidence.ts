// Runs every evaluation declared in controls.json against a target and grades each ASVS
// requirement of the chosen level from CLI evidence alone:
//   fail      an evaluation covering it returned a finding with severity error
//   review    only warnings: the evaluation needs a judgment it cannot make
//   pass      every evaluation covering it ran and found nothing
//   uncovered no evaluation covers it: left for the agent to judge
//   not-scanned  the target has no JS/TS or Vue file for the evaluators to read
// Usage: bun scripts/evidence.ts (--library <name>[@<version>] | --pack <dir>) --target <dir> [--level 1] [--exclude <glob>]...
// A missing prerequisite stops the run with exit code 2 and a message naming it.
import { parseArgs } from "node:util";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

const MIN_BUILDER = [0, 37];
const MIN_BUILDER_FETCH = [0, 48];

const stop = (message: string): never => {
  console.error(`asvs: ${message}`);
  process.exit(2);
};

const skill = resolve(import.meta.dir, "..");
const { values } = parseArgs({
  options: {
    pack: { type: "string" },
    library: { type: "string" },
    target: { type: "string" },
    level: { type: "string", default: "1" },
    exclude: { type: "string", multiple: true, default: [] },
  },
});
if (values.pack !== undefined && values.library !== undefined) stop("give --pack or --library, not both");
if (values.pack === undefined && values.library === undefined) {
  stop("--library <name>[@<version>] or --pack <dir> is required: the evaluators' published package or its directory");
}
if (values.target === undefined) stop("--target <dir> is required");
const pack = values.pack === undefined ? undefined : resolve(values.pack);
const target = resolve(values.target!);
if (pack !== undefined) {
  for (const file of ["project-builder.json", "controls.json"]) {
    if (!existsSync(`${pack}/${file}`)) stop(`${pack} has no ${file}; --pack must name the evaluators' package`);
  }
}
if (!existsSync(target) || !statSync(target).isDirectory()) stop(`target ${target} is not a directory`);
if (Bun.which("builder") === null) stop("the Project Builder CLI (builder) is not on PATH");
const version = Bun.spawnSync(["builder", "--version"]).stdout.toString().match(/(\d+)\.(\d+)\.\d+/);
if (version === null) stop("could not read the version of builder");
const [major, minor] = [Number(version![1]), Number(version![2])];
const floor = pack === undefined ? MIN_BUILDER_FETCH : MIN_BUILDER;
if (major < floor[0] || (major === floor[0] && minor < floor[1])) {
  stop(`builder ${version![0]} is older than ${floor.join(".")}.0${pack === undefined ? ", which --library needs" : ""}`);
}

type Controls = { standard: string; evaluations: Record<string, string[]> };
const npmView = (spec: string, field: string): unknown => {
  const proc = Bun.spawnSync(["npm", "view", spec, field, "--json"], { stderr: "pipe" });
  if (proc.exitCode !== 0) stop(`npm view ${spec} ${field} failed: ${proc.stderr.toString().trim()}`);
  const out = proc.stdout.toString().trim();
  return out === "" ? undefined : JSON.parse(out);
};
// The table and the evaluators must come from one version, so the version is resolved once and pinned
// in both reads. A range takes its lowest version, the one builder sync picks.
let library: string | undefined;
let controls: Controls;
if (pack === undefined) {
  if (Bun.which("npm") === null) stop("npm is not on PATH; --library reads the package's asvs table with npm view");
  const name = values.library!.replace(/(?<=.)@.*$/, "");
  const found = npmView(values.library!, "version");
  const exact = Array.isArray(found) ? found[0] : found;
  if (typeof exact !== "string") stop(`no published version of ${values.library} was found`);
  library = `${name}@${exact}`;
  const table = npmView(library, "asvs") as Controls | undefined;
  if (table?.evaluations === undefined) stop(`${library} publishes no asvs table in its package.json`);
  controls = table!;
} else {
  controls = await Bun.file(`${pack}/controls.json`).json();
}

type Finding = { rule: string; severity: "error" | "warning"; message: string; path?: string; range?: unknown };
const catalog: { requirements: { req_id: string; req_description: string; chapter_name: string; L: string }[] } =
  await Bun.file(`${skill}/catalog/asvs-5.0.0.flat.json`).json();
const inLevel = catalog.requirements.filter((r) => Number(r.L) <= Number(values.level));
const known = new Set(catalog.requirements.map((r) => r.req_id));

// Evaluators read JS/TS only. A target without such files would pass every
// covered requirement while nothing was checked, so those report not-scanned.
const scanned = Array.from(new Bun.Glob("**/*.{ts,tsx,js,jsx,mjs,cjs,vue}").scanSync({ cwd: target })).filter(
  (p) => !p.split("/").includes("node_modules") && !values.exclude.some((g) => new Bun.Glob(g).match(p)),
).length;

// `builder sync` installs a library at <cache>/<ecosystem>/<name>/<version>/package and links
// the SDK its Lock pins at ../node_modules/@pbuilder/sdk; builder refuses any other SDK root there.
const linkedSdk = pack === undefined ? undefined : resolve(pack, "../node_modules/@pbuilder/sdk");
const sdkRoot = linkedSdk !== undefined && existsSync(linkedSdk) ? ["--sdk-root", linkedSdk] : [];
const excludes = values.exclude.map((g) => `--exclude=${g}`);
// --fetch takes <library>:<schematic> for the default collection and <library>/<collection>:<schematic> otherwise.
const validate = (evaluation: string) => {
  if (library === undefined) return ["builder", "validate", "--manifest", pack!, ...sdkRoot, evaluation, ...excludes, "--output=json"];
  const [collection, schematic] = evaluation.split(":");
  const spec = collection === "default" ? `${library}:${schematic}` : `${library}/${collection}:${schematic}`;
  return ["builder", "validate", "--fetch", "--output=json", spec, ...excludes];
};

const runs = new Map<string, { findings: Finding[]; error?: unknown }>();
for (const [evaluation, ids] of Object.entries(controls.evaluations)) {
  for (const id of ids) if (!known.has(id)) throw new Error(`${evaluation} declares ${id}, which is not in the catalog`);
  const proc = Bun.spawnSync(validate(evaluation), { cwd: target, stderr: "pipe" });
  let envelope: { result?: { findings?: Finding[] }; error?: unknown };
  try {
    envelope = JSON.parse(proc.stdout.toString());
  } catch {
    envelope = { error: proc.stderr.toString().trim() || `builder exited with ${proc.exitCode} and no JSON` };
  }
  runs.set(evaluation, { findings: envelope.result?.findings ?? [], error: envelope.error ?? undefined });
}
// Every evaluation failing to run points at the setup (SDK, manifest), not at the target.
const errors = [...runs.values()].map((r) => r.error).filter((e) => e !== undefined);
if (runs.size > 0 && errors.length === runs.size) stop(`no evaluator could run: ${JSON.stringify(errors[0])}`);

const requirements = inLevel.map((r) => {
  const evaluations = Object.entries(controls.evaluations).filter(([, ids]) => ids.includes(r.req_id)).map(([e]) => e);
  const base = { id: r.req_id, chapter: r.chapter_name, description: r.req_description };
  if (evaluations.length === 0) return { ...base, status: "uncovered", source: null };
  const results = evaluations.map((e) => runs.get(e)!);
  const errored = evaluations.filter((_, i) => results[i].error !== undefined);
  const findings = results.flatMap((x) => x.findings).filter((f) => f.rule === r.req_id);
  if (scanned === 0) return { ...base, status: "not-scanned", source: "cli", evaluations, findings: [] };
  const status =
    findings.some((f) => f.severity === "error") ? "fail"
    : errored.length > 0 ? "error"
    : findings.length > 0 ? "review"
    : "pass";
  return { ...base, status, source: "cli", evaluations, findings, ...(errored.length > 0 && { errored }) };
});

const count = (s: string) => requirements.filter((r) => r.status === s).length;
console.log(JSON.stringify({
  standard: controls.standard,
  ...(library !== undefined && { library }),
  level: Number(values.level),
  target,
  scanned,
  coverage: { covered: requirements.length - count("uncovered"), total: requirements.length },
  summary: { fail: count("fail"), "not-scanned": count("not-scanned"), review: count("review"), pass: count("pass"), error: count("error"), uncovered: count("uncovered") },
  requirements,
}, null, 2));
