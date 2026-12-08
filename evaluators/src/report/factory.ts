// Writes the ASVS report: <output>/asvs-L<level>.json, .html and .md, from the evaluators'
// evidence.json and the agent's judgments.json in the same directory. When evidence.json is
// missing, or with --refresh, it runs the evidence generator first. judgments.json is optional:
// without it, every requirement the evaluators leave open is reported as not-judged.
import { find, invoke } from "@pbuilder/sdk/commons";
import { readConfig, write } from "../lib/config.ts";
import { type Evidence, type Judgment, merge } from "./merge.ts";
import { markdown, render } from "./render.ts";
import { TEMPLATE } from "./template.ts";
import type { Input } from "./schema.generated.ts";

const readJson = async <T>(path: string): Promise<T | undefined> => {
  const text = await find(path).read();
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`);
  }
};

export default async (input: Input) => {
  const config = await readConfig(input.config, input);
  const evidencePath = `${config.output}/evidence.json`;
  if (input.refresh || (await find(evidencePath).read()) === undefined) {
    await invoke("default:evidence", { config: input.config, include: input.include, exclude: input.exclude });
  }
  const evidence = (await readJson<Evidence>(evidencePath))!;
  const judgments = (await readJson<Record<string, Judgment>>(`${config.output}/judgments.json`)) ?? {};
  const name = (await readJson<{ name?: string }>("package.json"))?.name ?? "project";

  const report = merge(evidence, judgments, name);
  const base = `${config.output}/asvs-L${report.level}`;
  const descriptions = new Map(report.requirements.map((r) => [r.id, r.description ?? ""]));
  await write(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
  await write(`${base}.html`, render(report, TEMPLATE, descriptions, `asvs-L${report.level}.json`));
  await write(`${base}.md`, markdown(report, descriptions));
};
