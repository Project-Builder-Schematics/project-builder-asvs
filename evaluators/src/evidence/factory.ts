// Runs every evaluator of the package on the project and grades each ASVS requirement of the
// configured level from their findings alone:
//   fail         an evaluator covering it returned a finding with severity error
//   review       only warnings: the evaluator needs a judgment it cannot make
//   pass         every evaluator covering it ran and found nothing
//   error        an evaluator covering it could not run
//   not-scanned  the scope holds no JS, TS or Vue file for the evaluators to read
//   uncovered    no evaluator covers it: left for the agent to judge
// It writes <output>/evidence.json, which the report generator reads.
import { glob, invoke } from "@pbuilder/sdk/commons";
import catalog from "../lib/catalog/asvs-5.0.0.flat.json" with { type: "json" };
import controls from "../controls.json" with { type: "json" };
import { readConfig, write } from "../lib/config.ts";
import type { Input } from "./schema.generated.ts";

type Finding = { rule: string; severity: "error" | "warning"; message: string; path?: string; range?: unknown };
const CODE = "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,vue}";

// Code files inside the scope: every file `exclude` leaves, narrowed to those an `include` glob matches.
const scanned = async (include: string[], exclude: string[]) => {
  const ignore = ["**/node_modules/**", ...exclude];
  const code = (await glob(CODE, { ignore })).map((f) => f.path);
  if (include.length === 0) return code.length;
  const included = new Set((await Promise.all(include.map((g) => glob(g, { ignore })))).flat().map((f) => f.path));
  return code.filter((p) => included.has(p)).length;
};

const evaluate = async (name: string, scope: { include?: string[]; exclude?: string[] }) => {
  try {
    const result = (await invoke(name, scope)) as { items?: Finding[] } | undefined;
    return { findings: result?.items ?? [] };
  } catch (error) {
    return { findings: [], error: `${(error as Error).name}: ${(error as Error).message}` };
  }
};

export default async (input: Input) => {
  const config = await readConfig(input.config, input);
  const scope = {
    ...(config.include.length > 0 && { include: config.include }),
    ...(config.exclude.length > 0 && { exclude: config.exclude }),
  };
  const evaluations: Record<string, string[]> = controls.evaluations;
  const runs = new Map<string, { findings: Finding[]; error?: string }>();
  for (const name of Object.keys(evaluations)) runs.set(name, await evaluate(name, scope));
  const files = await scanned(config.include, config.exclude);

  const requirements = catalog.requirements.filter((r) => Number(r.L) <= config.level).map((r) => {
    const covering = Object.keys(evaluations).filter((name) => evaluations[name].includes(r.req_id));
    const base = { id: r.req_id, chapter: r.chapter_name, description: r.req_description };
    if (covering.length === 0) return { ...base, status: "uncovered", source: null };
    if (files === 0) return { ...base, status: "not-scanned", source: "cli", evaluations: covering, findings: [] };
    const errored = covering.filter((name) => runs.get(name)!.error !== undefined);
    const findings = covering.flatMap((name) => runs.get(name)!.findings).filter((f) => f.rule === r.req_id);
    const status =
      findings.some((f) => f.severity === "error") ? "fail"
      : errored.length > 0 ? "error"
      : findings.length > 0 ? "review"
      : "pass";
    return {
      ...base, status, source: "cli", evaluations: covering, findings,
      ...(errored.length > 0 && { errored, errors: errored.map((name) => runs.get(name)!.error) }),
    };
  });

  const count = (status: string) => requirements.filter((r) => r.status === status).length;
  const evidence = {
    standard: controls.standard,
    level: config.level,
    scope: { include: config.include, exclude: config.exclude },
    scanned: files,
    coverage: { covered: requirements.length - count("uncovered"), total: requirements.length },
    summary: Object.fromEntries(["fail", "review", "pass", "error", "not-scanned", "uncovered"].map((s) => [s, count(s)])),
    requirements,
  };
  await write(`${config.output}/evidence.json`, `${JSON.stringify(evidence, null, 2)}\n`);
};
