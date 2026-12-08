import { astLibrary } from "@pbuilder/sdk/typescript";
import { mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const ts = astLibrary.ts;
const root = resolve(import.meta.dir, "..");

type Report = { requirements: { id: string; verdict: string }[] };
type Labels = { fail: { id: string }[] };
type Adjudication = Record<string, { verdict: string }>;

const CODE = /\.[mc]?[jt]sx?$/;
const TEMPLATE = /\.(html?|ejs|hbs|handlebars)$/;

// Comments become spaces and newlines stay, so a label's path:line still points at the
// same code. Only the parser tells a comment from `//` inside a regex or a string.
export const stripComments = (path: string, text: string): string => {
  const ranges = new Map<number, number>();
  if (CODE.test(path)) {
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const visit = (node: import("typescript").Node) => {
      const comments = [...(ts.getLeadingCommentRanges(text, node.pos) ?? []), ...(ts.getTrailingCommentRanges(text, node.end) ?? [])];
      for (const { pos, end } of comments) ranges.set(pos, end);
      node.getChildren(file).forEach(visit);
    };
    visit(file);
  } else if (TEMPLATE.test(path)) {
    for (const m of text.matchAll(/<!--[\s\S]*?-->|<%#[\s\S]*?%>/g)) ranges.set(m.index, m.index + m[0].length);
  }
  let out = "";
  let at = 0;
  for (const [start, end] of [...ranges].sort(([a], [b]) => a - b)) {
    if (start < at) continue;
    out += text.slice(at, start) + text.slice(start, end).replace(/[^\n]/g, " ");
    at = end;
  }
  return out + text.slice(at);
};

const verdicts = (report: Report) => new Map(report.requirements.map((r) => [r.id, r.verdict]));

export const score = (labels: Labels, adjudication: Adjudication, reports: Report[]) => {
  const labelled = [...new Set(labels.fail.map((l) => l.id))].sort();
  const graded = reports.map(verdicts);
  const runs = graded.map((v) => {
    const fails = [...v].filter(([, verdict]) => verdict === "fail").map(([id]) => id);
    const trueFails = fails.filter((id) => labelled.includes(id) || adjudication[id]?.verdict === "tp").length;
    const falseFails = fails.filter((id) => !labelled.includes(id) && adjudication[id]?.verdict === "fp").length;
    return {
      fails: fails.length,
      recall: labelled.length === 0 ? 1 : labelled.filter((id) => v.get(id) === "fail").length / labelled.length,
      trueFails,
      falseFails,
      undecidable: fails.filter((id) => !labelled.includes(id) && adjudication[id]?.verdict === "undecidable").length,
      pending: fails.filter((id) => !labelled.includes(id) && adjudication[id] === undefined).sort(),
      precision: trueFails + falseFails === 0 ? 1 : trueFails / (trueFails + falseFails),
    };
  });
  const sequence = (id: string) => graded.map((v) => v.get(id) ?? "missing");
  const missed = Object.fromEntries(labelled.filter((id) => sequence(id).some((s) => s !== "fail")).map((id) => [id, sequence(id)]));
  const ids = [...new Set(graded.flatMap((v) => [...v.keys()]))].sort();
  const flips = Object.fromEntries(ids.map((id) => [id, sequence(id)]).filter(([, s]) => new Set(s).size > 1));
  return { labelled, runs, missed, stability: { total: ids.length, stable: ids.length - Object.keys(flips).length, flips } };
};

type Target = { name: string; blind: string; source: string; remove: string[]; blank?: string[] };

const TEXT = /\.(ya?ml|tf|json|sh|sol|conf|[mc]?[jt]sx?|html?|ejs|hbs|handlebars)$/;

const readJson = async <T>(path: string, fallback?: T): Promise<T> => {
  const file = Bun.file(path);
  if (!(await file.exists()) && fallback !== undefined) return fallback;
  return file.json();
};

const blind = async (target: Target) => {
  const source = join(root, target.source);
  const dest = join(root, "targets", target.blind);
  await rm(dest, { recursive: true, force: true });
  const removed = target.remove.map((pattern) => new Bun.Glob(pattern));
  const tracked = (await Bun.$`git -C ${source} ls-files`.text()).split("\n").filter(Boolean);
  let copied = 0;
  for (const path of tracked) {
    if (removed.some((glob) => glob.match(path))) continue;
    const file = Bun.file(join(source, path));
    if (!(await file.exists())) continue;
    await mkdir(dirname(join(dest, path)), { recursive: true });
    let body: string | typeof file = file;
    if (TEXT.test(path)) {
      body = stripComments(path, await file.text());
      for (const pattern of target.blank ?? []) body = body.replace(new RegExp(pattern, "gm"), (m) => " ".repeat(m.length));
    }
    await Bun.write(join(dest, path), body);
    copied++;
  }
  console.log(`${target.blind}: ${copied} of ${tracked.length} files`);
};

const percent = (n: number) => `${Math.round(n * 100)}%`;

const report = async (target: Target) => {
  const labels = await readJson<Labels>(join(root, "eval/labels", `${target.name}.json`));
  const adjudication = await readJson<Adjudication>(join(root, "eval/adjudication", `${target.name}.json`), {});
  const paths = [...new Bun.Glob(`eval/runs/${target.name}/*/reports/*/asvs-L1.json`).scanSync(root)].sort();
  const result = score(labels, adjudication, await Promise.all(paths.map((p) => readJson<Report>(join(root, p)))));
  const lines = [
    `## ${target.name}`,
    "",
    `${paths.length} runs. ${result.labelled.length} labelled failing requirements. Stable verdicts: ${result.stability.stable} of ${result.stability.total}.`,
    "",
    "| Run | Fails | Recall | Precision | True fails | False fails | Undecidable | Not adjudicated |",
    "|---|---|---|---|---|---|---|---|",
    ...result.runs.map((r, i) =>
      `| ${paths[i]!.split("/")[3]} | ${r.fails} | ${percent(r.recall)} | ${percent(r.precision)} | ${r.trueFails} | ${r.falseFails} | ${r.undecidable} | ${r.pending.length} |`),
    "",
    "Labelled requirements not graded fail in every run:",
    "",
    ...Object.entries(result.missed).map(([id, s]) => `- ${id}: ${s.join(", ")}`),
    "",
    "Verdicts that changed between runs:",
    "",
    ...Object.entries(result.stability.flips).map(([id, s]) => `- ${id}: ${s.join(", ")}`),
    "",
    `Not adjudicated: ${[...new Set(result.runs.flatMap((r) => r.pending))].sort().join(", ") || "none"}`,
    "",
  ];
  console.log(lines.join("\n"));
};

if (import.meta.main) {
  const [command, only] = Bun.argv.slice(2);
  const targets = (await readJson<Target[]>(join(root, "eval/targets.json"))).filter((t) => only === undefined || t.name === only);
  if (command === "blind") for (const t of targets) await blind(t);
  else if (command === "score") for (const t of targets) await report(t);
  else {
    console.error("usage: bun eval/measure.ts blind|score [target]");
    process.exit(2);
  }
}
