import { expect, test } from "bun:test";
import { merge } from "./merge.ts";

const evidence = {
  standard: "OWASP ASVS 5.0.0",
  level: 1,
  scope: { include: [], exclude: ["test/**"] },
  scanned: 10,
  coverage: { covered: 4, total: 6 },
  requirements: [
    { id: "V1.2.4", status: "fail", source: "cli", evaluations: ["default:sql"], findings: [{ rule: "V1.2.4", path: "a.ts" }] },
    { id: "V11.4.1", status: "pass", source: "cli", evaluations: ["default:weak-hash"], findings: [] },
    { id: "V1.3.2", status: "pass", source: "cli", evaluations: ["default:eval"], findings: [] },
    { id: "V3.4.2", status: "review", source: "cli", evaluations: ["default:cors"], findings: [{ rule: "V3.4.2", path: "b.ts" }] },
    { id: "V6.2.1", status: "uncovered", source: null },
    { id: "V6.3.1", status: "uncovered", source: null },
  ],
};
const judged = (verdict: string, extra = {}) => ({
  verdict, confidence: "high", evidence: ["a.ts:1 - why"], rationale: "read the flow", ...extra,
});
const byId = (report: { requirements: { id: string }[] }, id: string) =>
  report.requirements.find((r) => r.id === id) as Record<string, unknown>;

test("a CLI fail stays the CLI's, keeping the agent's note", () => {
  const report = merge(evidence, { "V1.2.4": judged("pass", { notes: "the query runs in a migration" }) }, "shop");
  expect(byId(report, "V1.2.4")).toMatchObject({ status: "fail", verdict: "fail", source: "cli", notes: "the query runs in a migration" });
});

test("a CLI pass stays the CLI's unless the agent cites a violation", () => {
  const report = merge(evidence, { "V11.4.1": judged("pass"), "V1.3.2": judged("fail", { rationale: "eval through a variable" }) }, "shop");
  expect(byId(report, "V11.4.1")).toMatchObject({ verdict: "pass", source: "cli" });
  expect(byId(report, "V1.3.2")).toMatchObject({
    status: "pass", verdict: "fail", source: "llm", confidence: "high", rationale: "eval through a variable",
  });
});

test("review and uncovered take the agent's verdict, and one with none is not-judged", () => {
  const report = merge(evidence, { "V3.4.2": judged("pass"), "V6.2.1": judged("not-applicable") }, "shop");
  expect(byId(report, "V3.4.2")).toMatchObject({ status: "review", verdict: "pass", source: "llm", evidence: ["a.ts:1 - why"] });
  expect(byId(report, "V6.2.1")).toMatchObject({ status: "uncovered", verdict: "not-applicable", source: "llm" });
  expect(byId(report, "V6.3.1")).toMatchObject({ status: "uncovered", verdict: "not-judged", source: null });
});

test("counts verdicts by source and keeps the evidence's header", () => {
  const report = merge(evidence, { "V3.4.2": judged("pass"), "V6.2.1": judged("fail") }, "shop");
  expect(report).toMatchObject({ standard: "OWASP ASVS 5.0.0", level: 1, target: "shop", scanned: 10, coverage: { covered: 4, total: 6 } });
  expect(report.verdictTotals).toEqual({ cli: { fail: 1, pass: 2 }, llm: { pass: 1, fail: 1 }, none: { "not-judged": 1 } });
});

test("rejects a judgment for a requirement outside the level and a verdict it does not know", () => {
  expect(() => merge(evidence, { "V9.9.9": judged("pass") }, "shop")).toThrow("V9.9.9 is not a level 1 requirement");
  expect(() => merge(evidence, { "V6.2.1": judged("maybe") }, "shop")).toThrow(
    'V6.2.1: verdict must be one of fail, pass, not-applicable, cannot-determine',
  );
  expect(() => merge(evidence, { "V6.2.1": judged("pass", { confidence: "sure" }) }, "shop")).toThrow(
    "V6.2.1: confidence must be one of high, medium, low",
  );
});
