import { expect, test } from "bun:test";
import { markdown } from "./render.ts";

const report = {
  standard: "OWASP ASVS 5.0.0",
  level: 1,
  target: "/x/app",
  coverage: { covered: 1, total: 3 },
  requirements: [
    {
      id: "V1.2.4", status: "fail", verdict: "fail", source: "cli", notes: "most are | offline",
      findings: [
        ...Array.from({ length: 7 }, (_, i) => ({ path: "src/db.ts", range: { start: { line: i + 1 } } })),
        { path: "migrations/001.js", range: { start: { line: 3 } } },
      ],
    },
    {
      id: "V6.2.8", status: "uncovered", verdict: "fail", source: "llm", confidence: "high",
      evidence: ["helper/utility.js:27 - strips <...> from the password"],
    },
    { id: "V6.4.2", status: "uncovered", verdict: "pass", source: "llm", confidence: "medium", evidence: ["a.js:1 - none"] },
  ],
};

test("groups by action and shows the first CLI findings, the rest as counts", () => {
  const md = markdown(report, new Map([["V6.2.8", "Verify the password exactly as received."]]));
  expect(md).toContain("| fail | 1 | 1 |");
  expect(md.indexOf("## Fix (1)")).toBeLessThan(md.indexOf("## Confirm and fix (1)"));
  expect(md).toContain("`src/db.ts:5`<br>+2 more<br>1 in offline or tooling code");
  expect(md).not.toContain("src/db.ts:6");
  expect(md).toContain("- V1.2.4: most are \\| offline");
});

test("escapes markup in evidence and lists only uncovered high-confidence LLM fails as candidates", () => {
  const md = markdown(report, new Map([["V6.2.8", "Verify the password exactly as received."]]));
  expect(md).toContain("strips &lt;...&gt; from the password");
  const candidates = md.slice(md.indexOf("## Candidates"));
  expect(candidates).toContain("- V6.2.8: Verify the password exactly as received.");
  expect(candidates).not.toContain("V1.2.4");
  expect(candidates).not.toContain("V6.4.2");
});

test("an LLM fail over a CLI pass is grouped by its confidence and listed as an evaluator miss", () => {
  const md = markdown(
    {
      ...report,
      requirements: [
        ...report.requirements,
        {
          id: "V1.2.4", status: "pass", verdict: "fail", source: "llm", confidence: "high",
          evidence: ["core/app.js:10 - SQL text built in a var"], rationale: "the evaluator resolves const only",
        },
      ].slice(1),
    },
    new Map(),
  );
  expect(md).toContain("## Fix (2)");
  const misses = md.slice(md.indexOf("## Evaluator misses"));
  expect(misses).toContain("- V1.2.4: the evaluator resolves const only");
  expect(misses).not.toContain("V6.2.8");
  expect(md.slice(md.indexOf("## Candidates"), md.indexOf("## Evaluator misses"))).not.toContain("V1.2.4");
});

test("lists the findings the agent dismissed, with its reason", () => {
  const md = markdown(
    {
      ...report,
      requirements: [{
        id: "V1.2.4", status: "fail", verdict: "pass", source: "llm", confidence: "high", findings: [],
        dismissed: [
          { file: "bin/seed.js", reason: "seed | script", findings: [{ path: "bin/seed.js" }, { path: "bin/seed.js" }] },
          { file: "src/db.ts", line: 3, reason: "binds every value", findings: [{ path: "src/db.ts" }] },
        ],
      }],
    },
    new Map(),
  );
  const dismissed = md.slice(md.indexOf("## Findings the agent dismissed"));
  expect(dismissed).toContain("- V1.2.4 `bin/seed.js` (2 findings): seed \\| script");
  expect(dismissed).toContain("- V1.2.4 `src/db.ts:3` (1 finding): binds every value");
});
