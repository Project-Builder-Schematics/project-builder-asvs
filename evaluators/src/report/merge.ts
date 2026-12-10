// Combines the evaluators' evidence with the agent's judgments into one report, where every
// requirement carries a verdict and the source it comes from:
//   CLI fail            stays the CLI's while a finding is left; the agent's verdict once it
//                       dismisses every finding, each dismissal with its reason
//   CLI error           stays the CLI's; a judgment adds only its notes
//   CLI pass            stays the CLI's, unless the agent cites a violation or finds no such
//                       feature: then the agent's fail or not-applicable, since a pass with no
//                       code to check would overstate what the evaluators read
//   review, uncovered, not-scanned   the agent's verdict, or not-judged when it gave none
// A judgment that names the evaluator status it judged, and that status has changed since, is
// stale: it is left out, so the evaluators' result stands, and the report lists it.
import { globRegExp } from "../lib/config.ts";
import type { Dismissal, Finding, Report, Requirement } from "./render.ts";

const VERDICTS = ["fail", "pass", "not-applicable", "cannot-determine"];
const CONFIDENCES = ["high", "medium", "low"];
const STATUSES = ["fail", "review", "pass", "error", "not-scanned", "uncovered"];

export type Judgment = {
  verdict: string;
  status?: string;
  confidence?: string;
  evidence?: string[];
  rationale?: string;
  notes?: string;
  dismissed?: { file: string; line?: number; reason?: string }[];
};
type Scope = { include?: string[]; exclude?: string[] };
export type Evidence = Omit<Report, "verdictTotals" | "target"> & { requirements: Requirement[]; scope?: Scope };

const check = (id: string, j: Judgment, ids: Set<string>, level: unknown) => {
  if (!ids.has(id)) throw new Error(`${id} is not a level ${level} requirement`);
  if (!VERDICTS.includes(j?.verdict)) throw new Error(`${id}: verdict must be one of ${VERDICTS.join(", ")}`);
  if (j.status !== undefined && !STATUSES.includes(j.status)) throw new Error(`${id}: status must be one of ${STATUSES.join(", ")}`);
  if (j.confidence !== undefined && !CONFIDENCES.includes(j.confidence)) {
    throw new Error(`${id}: confidence must be one of ${CONFIDENCES.join(", ")}`);
  }
  if (j.evidence !== undefined && (!Array.isArray(j.evidence) || j.evidence.some((e) => typeof e !== "string"))) {
    throw new Error(`${id}: evidence must be a list of strings`);
  }
};

const matches = (d: { file: string; line?: number }) => {
  const re = globRegExp(d.file);
  return (f: Finding) => re.test(f.path ?? "") && (d.line === undefined || f.range?.start?.line === d.line);
};

const dismiss = (r: Requirement, j: Judgment): Dismissal[] =>
  (j.dismissed ?? []).map((d) => {
    const ref = d.line === undefined ? d.file : `${d.file}:${d.line}`;
    if (r.status !== "fail") throw new Error(`${r.id}: only a requirement the evaluators failed has findings to dismiss`);
    if (typeof d.reason !== "string" || !d.reason.trim()) throw new Error(`${r.id}: dismissing ${ref} needs a reason`);
    const findings = (r.findings ?? []).filter(matches(d));
    if (findings.length === 0) throw new Error(`${r.id}: no finding at ${ref} to dismiss`);
    return { ...d, reason: d.reason, findings };
  });

// The agent may read any file, but a citation of one the scope leaves out rests on code the
// evaluators did not grade: the report marks it.
const outside = (scope: Scope | undefined) => {
  const include = (scope?.include ?? []).map(globRegExp);
  const exclude = (scope?.exclude ?? []).map(globRegExp);
  return (citation: string) => {
    const path = /^(\S+?):\d/.exec(citation)?.[1] ?? citation.split(" ")[0];
    return exclude.some((re) => re.test(path)) || (include.length > 0 && !include.some((re) => re.test(path)));
  };
};

const judgedBy = (r: Requirement, j: Judgment, isOutside: (citation: string) => boolean): Requirement => ({
  ...r,
  verdict: j.verdict,
  source: "llm",
  confidence: j.confidence ?? null,
  evidence: j.evidence ?? [],
  rationale: j.rationale ?? null,
  ...(j.notes && { notes: j.notes }),
  ...((j.evidence ?? []).some(isOutside) && { outOfScope: j.evidence!.filter(isOutside) }),
});

export const merge = (evidence: Evidence, judgments: Record<string, Judgment>, target: string): Report & { requirements: Requirement[] } => {
  const ids = new Set(evidence.requirements.map((r) => r.id));
  const isOutside = outside(evidence.scope);
  for (const [id, j] of Object.entries(judgments)) check(id, j, ids, evidence.level);

  const requirements = evidence.requirements.map((r): Requirement => {
    const current = judgments[r.id];
    const stale = current?.status !== undefined && current.status !== r.status ? { stale: current.status } : {};
    const j = "stale" in stale ? undefined : current;
    const notes = j?.notes ? { notes: j.notes } : {};
    const dismissed = j ? dismiss(r, j) : [];
    if (dismissed.length) {
      const left = (r.findings ?? []).filter((f) => !dismissed.some((d) => matches(d)(f)));
      return left.length
        ? { ...r, findings: left, dismissed, verdict: "fail", source: "cli", ...notes }
        : { ...judgedBy(r, j!, isOutside), findings: [], dismissed };
    }
    switch (r.status) {
      case "fail":
      case "error":
        return { ...r, verdict: r.status, source: "cli", ...notes, ...stale };
      case "pass":
        return j?.verdict === "fail" || j?.verdict === "not-applicable" ? judgedBy(r, j, isOutside) : { ...r, verdict: "pass", source: "cli", ...notes, ...stale };
      default:
        return j ? judgedBy(r, j, isOutside) : { ...r, verdict: "not-judged", source: null, ...stale };
    }
  });

  const verdictTotals: Record<string, Record<string, number>> = {};
  for (const r of requirements) {
    const source = r.source ?? "none";
    verdictTotals[source] ??= {};
    verdictTotals[source][r.verdict!] = (verdictTotals[source][r.verdict!] ?? 0) + 1;
  }
  return { ...evidence, target, verdictTotals, requirements };
};
