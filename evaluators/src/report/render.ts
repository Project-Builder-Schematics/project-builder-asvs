// Renders a merged report as a self-contained HTML page and as Markdown.
const basename = (path: string) => path.replace(/\/+$/, "").split("/").pop() ?? path;

export type Finding = { message?: string; path?: string; range?: { start?: { line?: number } } };
export type Dismissal = { file: string; line?: number; reason: string; findings: Finding[] };
export type Requirement = {
  id: string;
  chapter?: string;
  description?: string;
  status?: string;
  verdict?: string;
  source?: string | null;
  confidence?: string | null;
  evidence?: string[] | null;
  rationale?: string | null;
  evaluations?: string[];
  findings?: Finding[];
  notes?: string | null;
  dismissed?: Dismissal[];
  stale?: string;
  outOfScope?: string[];
};
export type Report = {
  standard?: string;
  level?: number | string;
  target?: string;
  scanned?: number;
  coverage?: { covered?: number; total?: number };
  verdictTotals?: Record<string, Record<string, number>>;
  requirements?: Requirement[];
};

export const VERDICT_ORDER = ["fail", "pass", "not-applicable", "cannot-determine", "review", "error", "not-judged"];
const TONE: Record<string, string> = { fail: "bad", error: "bad", review: "warn", "cannot-determine": "warn", "not-judged": "warn", pass: "good" };

export const esc = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const verdictOf = (r: Requirement) => r.verdict ?? r.status ?? "unknown";
const sourceOf = (r: Requirement) => (r.source === "cli" ? "CLI" : r.source === "llm" ? "LLM" : "n/a");

export function orderedVerdicts(present: Iterable<string>): string[] {
  const set = new Set(present);
  const known = VERDICT_ORDER.filter((v) => set.has(v));
  return [...known, ...[...set].filter((v) => !VERDICT_ORDER.includes(v)).sort()];
}

type Action = { key: string; title: string; explain: string };
// Ordered by what to do first. `none` renders collapsed at the end.
export const ACTIONS: Action[] = [
  { key: "fix", title: "Fix", explain: "The agent read the flow from entry point to sink and found code that violates the requirement." },
  {
    key: "confirm",
    title: "Confirm and fix",
    explain: "An evaluator flagged this code. The check is deterministic, but read the note: findings can sit in code no request reaches.",
  },
  { key: "investigate", title: "Investigate", explain: "A likely violation from a targeted search, or a warning that needs context the evaluator cannot see." },
  { key: "outside", title: "Check outside the code", explain: "Depends on deployment, infrastructure or process the repository does not show." },
  { key: "unjudged", title: "Not judged", explain: "No evaluator covers it and no agent judged it. Run the asvs-evaluate agent skill to judge it." },
  { key: "none", title: "No action", explain: "Satisfied, with a citation, or the application has no such feature." },
];
const CONFIDENCE_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

export function actionOf(r: Requirement): string {
  const verdict = verdictOf(r);
  if (verdict === "fail") return r.source === "cli" ? "confirm" : r.confidence === "high" ? "fix" : "investigate";
  if (verdict === "not-judged" && !r.findings?.length) return "unjudged";
  if (verdict === "review" || verdict === "error" || verdict === "not-judged") return "investigate";
  if (verdict === "cannot-determine") return "outside";
  return "none";
}

const idKey = (id: string) => id.replace(/^V/, "").split(".").map(Number);
export function byPriority(a: Requirement, b: Requirement): number {
  const rank = (r: Requirement) => (r.source === "cli" ? -1 : CONFIDENCE_RANK[r.confidence ?? ""] ?? 3);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  const [x, y] = [idKey(a.id), idKey(b.id)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

// Code that runs outside user requests, recognised by path only: migrations, seeds,
// scripts, test harnesses and repository tooling.
const OFFLINE = /(^|\/)(migrations?|seeds?|scripts|bin|testing|tests?|__tests__|fixtures|e2e[^/]*|\.claude|\.github|\.husky)\//;
export const isOffline = (path: string) => OFFLINE.test(path);

const OUTSIDE = "outside the configured scope";
const evidenceItem = (r: Requirement) => (e: string) => {
  const m = /^(\S+?:\d+(?:-\d+)?)( - .*)?$/.exec(e);
  const mark = r.outOfScope?.includes(e) ? ` <span class="tag warn">${OUTSIDE}</span>` : "";
  return (m ? `<code>${esc(m[1])}</code>${esc(m[2] ?? "")}` : esc(e)) + mark;
};
const findingItem = (f: Finding) => {
  const line = f.range?.start?.line;
  return `<code>${esc(f.path ?? "?")}${line === undefined ? "" : `:${esc(line)}`}</code>${f.message ? ` - ${esc(f.message)}` : ""}`;
};
const list = (items: string[]) => (items.length ? `<ul class="ev">${items.map((e) => `<li>${e}</li>`).join("")}</ul>` : "");

function evidence(r: Requirement): string {
  if (r.evidence?.length) return list(r.evidence.map(evidenceItem(r)));
  const findings = r.findings ?? [];
  const offline = findings.filter((f) => isOffline(f.path ?? ""));
  if (offline.length === 0) return list(findings.map(findingItem));
  const app = findings.filter((f) => !isOffline(f.path ?? ""));
  return `<p class="zone">Application code <b>${app.length}</b></p>${list(app.map(findingItem))}
<details class="zone"><summary>Offline and tooling code (by path) <b>${offline.length}</b></summary>${list(offline.map(findingItem))}</details>`;
}

const staleNote = (r: Requirement) =>
  `Judged when the evaluators said ${r.stale}; they now say ${r.status}. The evaluators' result stands until it is judged again.`;

const dismissalRef = (d: Dismissal) => (d.line === undefined ? d.file : `${d.file}:${d.line}`);
const plural = (n: number) => `${n} finding${n === 1 ? "" : "s"}`;

function dismissedList(r: Requirement): string {
  const ds = r.dismissed ?? [];
  if (ds.length === 0) return "";
  const n = ds.reduce((sum, d) => sum + d.findings.length, 0);
  const items = ds.map((d) => `<code>${esc(dismissalRef(d))}</code> (${plural(d.findings.length)}) - ${esc(d.reason)}`);
  return `<details class="zone"><summary>Dismissed by the agent <b>${n}</b></summary>${list(items)}</details>`;
}

function requirement(r: Requirement, description: string | undefined): string {
  const src = sourceOf(r);
  const verdict = verdictOf(r);
  const why = r.rationale ?? (r.evaluations?.length ? `Evaluators: ${r.evaluations.join(", ")}` : "");
  return `<article class="req" id="${esc(r.id)}">
<div class="row"><span class="id">${esc(r.id)}</span><span class="tag ${TONE[verdict] ?? "mut"}">${esc(verdict)}</span><span class="badge ${src.toLowerCase()}">Source: ${src}</span>${
    r.confidence ? `<span class="badge conf">Confidence: ${esc(r.confidence)}</span>` : ""
  }${r.chapter ? `<span class="chapter">${esc(r.chapter)}</span>` : ""}</div>
${description ? `<p class="desc">${esc(description)}</p>` : ""}
${r.notes ? `<p class="callout"><b>Agent note</b> ${esc(r.notes)}</p>` : ""}
${r.stale ? `<p class="callout"><b>Stale judgment</b> ${esc(staleNote(r))}</p>` : ""}
${evidence(r)}
${dismissedList(r)}
${why ? `<details><summary>Rationale</summary><p>${esc(why)}</p></details>` : ""}
</article>`;
}

const SOURCE_LABEL: Record<string, string> = { cli: "CLI", llm: "LLM", none: "None" };
const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s.toUpperCase();

function tally(report: Report, reqs: Requirement[]) {
  const t: Record<string, Record<string, number>> = report.verdictTotals ?? {};
  if (!report.verdictTotals) {
    for (const r of reqs) {
      const s = r.source === "cli" || r.source === "llm" ? r.source : "none";
      t[s] ??= {};
      t[s][verdictOf(r)] = (t[s][verdictOf(r)] ?? 0) + 1;
    }
  }
  const sources = ["cli", "llm", ...Object.keys(t).filter((k) => k !== "cli" && k !== "llm")];
  return { sources, count: (s: string, v: string) => t[s]?.[v] ?? 0 };
}

function totals(report: Report, reqs: Requirement[], verdicts: string[]): string {
  const { sources, count } = tally(report, reqs);
  const sum = (s: string) => verdicts.reduce((n, v) => n + count(s, v), 0);
  const head = `<tr><th>Verdict</th>${sources.map((s) => `<th class="n">${esc(sourceLabel(s))}</th>`).join("")}</tr>`;
  const rows = verdicts.map(
    (v) => `<tr><td><span class="tag ${TONE[v] ?? "mut"}">${esc(v)}</span></td>${sources.map((s) => `<td class="n">${count(s, v)}</td>`).join("")}</tr>`,
  );
  const total = `<tr class="sum"><td>Total</td>${sources.map((s) => `<td class="n">${sum(s)}</td>`).join("")}</tr>`;
  return `<table class="totals">${head}${rows.join("")}${total}</table>`;
}

function groupByAction(reqs: Requirement[]): Map<string, Requirement[]> {
  const groups = new Map<string, Requirement[]>(ACTIONS.map((a) => [a.key, []]));
  for (const r of reqs) groups.get(actionOf(r))!.push(r);
  for (const items of groups.values()) items.sort(byPriority);
  return groups;
}

const CLI_EVIDENCE_SHOWN = 5;
const cell = (value: unknown) =>
  String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
const findingRef = (f: Finding) => `${f.path ?? "?"}${f.range?.start?.line === undefined ? "" : `:${f.range.start.line}`}`;

function evidenceCell(r: Requirement): string {
  if (r.evidence?.length) return r.evidence.map((e) => cell(e) + (r.outOfScope?.includes(e) ? ` (${OUTSIDE})` : "")).join("<br>");
  const findings = r.findings ?? [];
  const app = findings.filter((f) => !isOffline(f.path ?? ""));
  const offline = findings.length - app.length;
  const refs = new Map<string, number>();
  for (const f of app) refs.set(findingRef(f), (refs.get(findingRef(f)) ?? 0) + 1);
  const lines = [...refs];
  const shown = lines.slice(0, CLI_EVIDENCE_SHOWN).map(([ref, n]) => `\`${cell(ref)}\`${n > 1 ? ` (${n})` : ""}`);
  if (lines.length > CLI_EVIDENCE_SHOWN) shown.push(`+${lines.length - CLI_EVIDENCE_SHOWN} more`);
  if (offline > 0) shown.push(`${offline} in offline or tooling code`);
  return shown.join("<br>");
}

// The verdicts no evaluator could reach and the agent is sure of: what to automate next.
export const candidates = (reqs: Requirement[]) =>
  reqs.filter((r) => r.status === "uncovered" && r.source === "llm" && r.verdict === "fail" && r.confidence === "high");

// An evaluator passed it and the agent cited a violation anyway: what to fix in the evaluator.
export const misses = (reqs: Requirement[]) => reqs.filter((r) => r.status === "pass" && r.source === "llm" && r.verdict === "fail");

export function markdown(report: Report, descriptions: Map<string, string>): string {
  const reqs = report.requirements ?? [];
  const groups = groupByAction(reqs);
  const verdicts = orderedVerdicts(reqs.map(verdictOf));
  const { sources, count } = tally(report, reqs);
  const lines = [
    `# ${report.standard ?? "ASVS"} level ${report.level ?? "?"}: ${basename(report.target ?? "unknown")}`,
    "",
    `Covered by evaluators: ${report.coverage?.covered ?? 0} of ${report.coverage?.total ?? 0} requirements. Files scanned: ${report.scanned ?? "not recorded"}.`,
    "",
    `| Verdict | ${sources.map(sourceLabel).join(" | ")} |`,
    `|---|${sources.map(() => "---|").join("")}`,
    ...verdicts.map((v) => `| ${v} | ${sources.map((s) => count(s, v)).join(" | ")} |`),
  ];
  for (const a of ACTIONS) {
    const items = groups.get(a.key)!;
    if (items.length === 0) continue;
    lines.push("", `## ${a.title} (${items.length})`, "", a.explain, "", "| Requirement | Verdict | Source | Confidence | Evidence |", "|---|---|---|---|---|");
    for (const r of items) {
      lines.push(`| ${r.id} | ${verdictOf(r)} | ${sourceOf(r)} | ${r.confidence ?? ""} | ${evidenceCell(r)} |`);
    }
    const noted = items.filter((r) => r.notes);
    if (noted.length) lines.push("", ...noted.map((r) => `- ${r.id}: ${cell(r.notes)}`));
  }
  const next = candidates(reqs);
  if (next.length) {
    lines.push("", "## Candidates for the next evaluators", "", "LLM fails at high confidence on requirements no evaluator covers.", "");
    lines.push(...next.map((r) => `- ${r.id}: ${cell(r.description ?? descriptions.get(r.id))}`));
  }
  const missed = misses(reqs);
  if (missed.length) {
    lines.push("", "## Evaluator misses", "", "The evaluators passed these, and the agent cited code that violates them.", "");
    lines.push(...missed.map((r) => `- ${r.id}: ${cell(r.rationale)}`));
  }
  const dismissed = reqs.filter((r) => r.dismissed?.length);
  if (dismissed.length) {
    lines.push("", "## Findings the agent dismissed", "", "Evaluator findings the agent judged not to violate the requirement. Check the reasons.", "");
    for (const r of dismissed) {
      lines.push(...r.dismissed!.map((d) => `- ${r.id} \`${cell(dismissalRef(d))}\` (${plural(d.findings.length)}): ${cell(d.reason)}`));
    }
  }
  const stale = reqs.filter((r) => r.stale);
  if (stale.length) {
    lines.push("", "## Stale judgments", "", "Judgments of an evaluator result that has changed since. Run the agent skill again to judge them.", "");
    lines.push(...stale.map((r) => `- ${r.id}: ${cell(staleNote(r))}`));
  }
  return `${lines.join("\n")}\n`;
}

export function render(report: Report, template: string, descriptions: Map<string, string>, sourceFile: string): string {
  const reqs = report.requirements ?? [];
  const groups = groupByAction(reqs);
  const verdicts = orderedVerdicts([...reqs.map(verdictOf), ...Object.values(report.verdictTotals ?? {}).flatMap((o) => Object.keys(o))]);

  const card = (a: Action) => {
    const n = groups.get(a.key)!.length;
    return `<a class="card action ${a.key}${n ? "" : " empty"}" href="#action-${a.key}"><p class="k">${esc(a.title)}</p><p class="big">${n}</p><p class="note">${esc(a.explain)}</p></a>`;
  };
  const body = (a: Action) => groups.get(a.key)!.map((r) => requirement(r, r.description ?? descriptions.get(r.id))).join("\n");
  const sections = ACTIONS.filter((a) => groups.get(a.key)!.length)
    .map((a) => {
      const n = groups.get(a.key)!.length;
      const header = `<h2>${esc(a.title)}</h2><span class="count">${n} requirement${n === 1 ? "" : "s"}</span>`;
      return a.key === "none"
        ? `<section class="action" id="action-${a.key}"><details><summary><header>${header}</header></summary><p class="note">${esc(a.explain)}</p>${body(a)}</details></section>`
        : `<section class="action" id="action-${a.key}"><header>${header}</header><p class="note">${esc(a.explain)}</p>${body(a)}</section>`;
    })
    .join("\n");

  const covered = report.coverage?.covered ?? 0;
  const total = report.coverage?.total ?? 0;
  const target = report.target ?? "unknown";
  const values: Record<string, string> = {
    title: `${esc(report.standard)} L${esc(report.level)} - ${esc(basename(target))}`,
    standard: esc(report.standard ?? "Unknown standard"),
    level: esc(report.level ?? "?"),
    target: esc(target),
    targetName: esc(basename(target)),
    scanned: report.scanned === undefined ? "not recorded" : esc(report.scanned),
    covered: String(covered),
    coverageTotal: String(total),
    coveragePct: String(total ? Math.round((covered / total) * 100) : 0),
    totalsTable: totals(report, reqs, verdicts),
    summary: ACTIONS.filter((a) => a.key !== "none").map(card).join(""),
    noAction: String(groups.get("none")!.length),
    sections,
    sourceFile: esc(sourceFile),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? m);
}

