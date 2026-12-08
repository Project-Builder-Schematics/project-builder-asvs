// Combines the evaluators' evidence with the agent's judgments into one report, where every
// requirement carries a verdict and the source it comes from:
//   CLI fail or error   stays the CLI's; a judgment adds only its notes
//   CLI pass            stays the CLI's, unless the agent cites a violation: then the agent's fail
//   review, uncovered, not-scanned   the agent's verdict, or not-judged when it gave none
import type { Report, Requirement } from "./render.ts";

const VERDICTS = ["fail", "pass", "not-applicable", "cannot-determine"];
const CONFIDENCES = ["high", "medium", "low"];

export type Judgment = {
  verdict: string;
  confidence?: string;
  evidence?: string[];
  rationale?: string;
  notes?: string;
};
export type Evidence = Omit<Report, "verdictTotals" | "target"> & { requirements: Requirement[] };

const check = (id: string, j: Judgment, ids: Set<string>, level: unknown) => {
  if (!ids.has(id)) throw new Error(`${id} is not a level ${level} requirement`);
  if (!VERDICTS.includes(j?.verdict)) throw new Error(`${id}: verdict must be one of ${VERDICTS.join(", ")}`);
  if (j.confidence !== undefined && !CONFIDENCES.includes(j.confidence)) {
    throw new Error(`${id}: confidence must be one of ${CONFIDENCES.join(", ")}`);
  }
  if (j.evidence !== undefined && (!Array.isArray(j.evidence) || j.evidence.some((e) => typeof e !== "string"))) {
    throw new Error(`${id}: evidence must be a list of strings`);
  }
};

const judgedBy = (r: Requirement, j: Judgment): Requirement => ({
  ...r,
  verdict: j.verdict,
  source: "llm",
  confidence: j.confidence ?? null,
  evidence: j.evidence ?? [],
  rationale: j.rationale ?? null,
  ...(j.notes && { notes: j.notes }),
});

export const merge = (evidence: Evidence, judgments: Record<string, Judgment>, target: string): Report & { requirements: Requirement[] } => {
  const ids = new Set(evidence.requirements.map((r) => r.id));
  for (const [id, j] of Object.entries(judgments)) check(id, j, ids, evidence.level);

  const requirements = evidence.requirements.map((r): Requirement => {
    const j = judgments[r.id];
    const notes = j?.notes ? { notes: j.notes } : {};
    switch (r.status) {
      case "fail":
      case "error":
        return { ...r, verdict: r.status, source: "cli", ...notes };
      case "pass":
        return j?.verdict === "fail" ? judgedBy(r, j) : { ...r, verdict: "pass", source: "cli", ...notes };
      default:
        return j ? judgedBy(r, j) : { ...r, verdict: "not-judged", source: null };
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
