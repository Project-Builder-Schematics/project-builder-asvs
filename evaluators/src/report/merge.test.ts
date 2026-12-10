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

test("a CLI pass becomes the agent's not-applicable when the code has no such feature", () => {
  const report = merge(evidence, { "V11.4.1": judged("not-applicable", { rationale: "no hashing in scope" }), "V1.3.2": judged("cannot-determine") }, "shop");
  expect(byId(report, "V11.4.1")).toMatchObject({
    status: "pass", verdict: "not-applicable", source: "llm", confidence: "high", rationale: "no hashing in scope",
  });
  expect(byId(report, "V1.3.2")).toMatchObject({ verdict: "pass", source: "cli" });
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

const failing = {
  ...evidence,
  requirements: [
    {
      id: "V1.2.4", status: "fail", source: "cli", evaluations: ["default:sql"],
      findings: [
        { path: "src/db.ts", range: { start: { line: 3 } }, message: "built query" },
        { path: "bin/seed.js", range: { start: { line: 9 } }, message: "built query" },
        { path: "bin/seed.js", range: { start: { line: 20 } }, message: "built query" },
      ],
    },
    ...evidence.requirements.slice(1),
  ],
};

test("dismissing every finding of a CLI fail makes it the agent's verdict and keeps what it dismissed", () => {
  const report = merge(failing, {
    "V1.2.4": judged("pass", {
      dismissed: [
        { file: "src/db.ts", line: 3, reason: "binds every value" },
        { file: "bin/seed.js", reason: "seed script, no request reaches it" },
      ],
    }),
  }, "shop");
  expect(byId(report, "V1.2.4")).toMatchObject({
    status: "fail", verdict: "pass", source: "llm", findings: [],
    dismissed: [
      { file: "src/db.ts", line: 3, reason: "binds every value", findings: [failing.requirements[0].findings[0]] },
      { file: "bin/seed.js", reason: "seed script, no request reaches it", findings: failing.requirements[0].findings.slice(1) },
    ],
  });
  expect(report.verdictTotals).toMatchObject({ llm: { pass: 1 } });
});

test("a CLI fail with a finding left stays the CLI's, with only the findings left", () => {
  const report = merge(failing, { "V1.2.4": judged("pass", { dismissed: [{ file: "bin/seed.js", reason: "seed script" }] }) }, "shop");
  expect(byId(report, "V1.2.4")).toMatchObject({
    verdict: "fail", source: "cli", findings: [failing.requirements[0].findings[0]],
    dismissed: [{ file: "bin/seed.js", reason: "seed script", findings: failing.requirements[0].findings.slice(1) }],
  });
});

test("rejects a dismissal that matches no finding, has no reason, or targets a requirement the evaluators did not fail", () => {
  const dismiss = (id: string, d: object) => merge(failing, { [id]: judged("pass", { dismissed: [d] }) }, "shop");
  expect(() => dismiss("V1.2.4", { file: "src/db.ts", line: 4, reason: "x" })).toThrow("V1.2.4: no finding at src/db.ts:4 to dismiss");
  expect(() => dismiss("V1.2.4", { file: "src/db.ts", line: 3 })).toThrow("V1.2.4: dismissing src/db.ts:3 needs a reason");
  expect(() => dismiss("V11.4.1", { file: "a.ts", reason: "x" })).toThrow(
    "V11.4.1: only a requirement the evaluators failed has findings to dismiss",
  );
});

test("a dismissal's file can be a glob: * stays within a folder, ** crosses folders", () => {
  const report = merge(failing, { "V1.2.4": judged("pass", { dismissed: [{ file: "bin/**", reason: "scripts" }, { file: "src/*.ts", line: 3, reason: "binds" }] }) }, "shop");
  expect(byId(report, "V1.2.4")).toMatchObject({ verdict: "pass", source: "llm", findings: [] });
  expect(() => merge(failing, { "V1.2.4": judged("pass", { dismissed: [{ file: "*.js", reason: "x" }] }) }, "shop")).toThrow(
    "V1.2.4: no finding at *.js to dismiss",
  );
});

test("a judgment of an evaluator status that has since changed is stale: the evaluators' result stands", () => {
  const report = merge(
    evidence,
    {
      "V1.3.2": judged("fail", { status: "fail", dismissed: [{ file: "gone.ts", reason: "constant" }] }),
      "V11.4.1": judged("fail", { status: "pass" }),
      "V3.4.2": judged("pass", { status: "fail" }),
    },
    "shop",
  );
  expect(byId(report, "V1.3.2")).toMatchObject({ status: "pass", verdict: "pass", source: "cli", stale: "fail" });
  expect(byId(report, "V1.3.2")).not.toHaveProperty("rationale");
  expect(byId(report, "V11.4.1")).toMatchObject({ verdict: "fail", source: "llm" });
  expect(byId(report, "V11.4.1")).not.toHaveProperty("stale");
  expect(byId(report, "V3.4.2")).toMatchObject({ verdict: "not-judged", source: null, stale: "fail" });
});

test("rejects a status the evidence does not use", () => {
  expect(() => merge(evidence, { "V6.2.1": judged("pass", { status: "ok" }) }, "shop")).toThrow(
    "V6.2.1: status must be one of fail, review, pass, error, not-scanned, uncovered",
  );
});

test("marks the agent's citations of files the scope leaves out", () => {
  const scoped = { ...evidence, scope: { include: [], exclude: ["test/**", "data/static/**"] } };
  const report = merge(
    scoped,
    { "V6.2.1": judged("fail", { evidence: ["data/static/users.yml:3 - admin123", "routes/login.ts:9 - logs in", "test/a.ts:1 - x"] }) },
    "shop",
  );
  expect(byId(report, "V6.2.1").outOfScope).toEqual(["data/static/users.yml:3 - admin123", "test/a.ts:1 - x"]);
  expect(byId(merge(scoped, { "V6.2.1": judged("fail") }, "shop"), "V6.2.1")).not.toHaveProperty("outOfScope");
  const included = { ...evidence, scope: { include: ["routes/**"], exclude: [] } };
  expect(byId(merge(included, { "V6.2.1": judged("fail", { evidence: ["lib/a.ts:1 - x", "routes/b.ts:2 - y"] }) }, "shop"), "V6.2.1").outOfScope)
    .toEqual(["lib/a.ts:1 - x"]);
});
