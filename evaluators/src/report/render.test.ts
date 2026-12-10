import { expect, test } from "bun:test";
import { markdown, render } from "./render.ts";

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

const open = {
  ...report,
  verdictTotals: { cli: { fail: 1 }, none: { "not-judged": 2 } },
  requirements: [
    {
      id: "V1.5.1", status: "fail", verdict: "fail", source: "cli",
      findings: [
        { path: "lib/xml.ts", range: { start: { line: 35, column: 18 } }, message: "XML_PARSE_NOENT" },
        { path: "lib/xml.ts", range: { start: { line: 35, column: 56 } }, message: "XML_PARSE_DTDLOAD" },
      ],
    },
    {
      id: "V3.4.2", status: "review", verdict: "not-judged", source: null,
      findings: [{ path: "server.ts", range: { start: { line: 183 } }, severity: "warning" }],
    },
    { id: "V5.1.1", status: "uncovered", verdict: "not-judged", source: null },
  ],
};

test("counts the requirements nobody judged and keeps those with evidence apart from those without", () => {
  const md = markdown(open, new Map());
  expect(md).toContain("| Verdict | CLI | LLM | None |");
  expect(md).toContain("| not-judged | 0 | 0 | 2 |");
  const investigate = md.slice(md.indexOf("## Investigate (1)"), md.indexOf("## Not judged (1)"));
  expect(investigate).toContain("| V3.4.2 | not-judged | n/a |  | `server.ts:183` |");
  expect(investigate).not.toContain("V5.1.1");
  expect(md.slice(md.indexOf("## Not judged (1)"))).toContain("| V5.1.1 | not-judged |");
});

test("the HTML report gives the requirements nobody judged their own card and a None column", () => {
  const html = render(open, "{{totalsTable}}{{summary}}", new Map(), "x.json");
  expect(html).toContain('<th class="n">None</th>');
  expect(html).toMatch(/action investigate[^"]*" href="#action-investigate"><p class="k">Investigate<\/p><p class="big">1</);
  expect(html).toMatch(/action unjudged[^"]*" href="#action-unjudged"><p class="k">Not judged<\/p><p class="big">1</);
});

test("shows a line with several findings once, with their count", () => {
  const md = markdown(open, new Map());
  expect(md).toContain("| V1.5.1 | fail | CLI |  | `lib/xml.ts:35` (2) |");
});

test("lists the stale judgments and tells to judge them again", () => {
  const stale = {
    ...report,
    requirements: [{ id: "V1.5.1", status: "pass", verdict: "pass", source: "cli", stale: "fail", findings: [] }],
  };
  const md = markdown(stale, new Map());
  expect(md.slice(md.indexOf("## Stale judgments"))).toContain(
    "- V1.5.1: Judged when the evaluators said fail; they now say pass. The evaluators' result stands until it is judged again.",
  );
  expect(render(stale, "{{sections}}", new Map(), "x.json")).toContain(
    '<p class="callout"><b>Stale judgment</b> Judged when the evaluators said fail; they now say pass. The evaluators&#39; result stands until it is judged again.</p>',
  );
});

test("marks a citation outside the configured scope", () => {
  const scoped = {
    ...report,
    requirements: [{
      id: "V6.3.2", status: "uncovered", verdict: "fail", source: "llm", confidence: "high",
      evidence: ["data/static/users.yml:3 - admin123", "routes/login.ts:9 - logs in"], outOfScope: ["data/static/users.yml:3 - admin123"],
    }],
  };
  expect(markdown(scoped, new Map())).toContain("data/static/users.yml:3 - admin123 (outside the configured scope)<br>routes/login.ts:9 - logs in |");
  expect(render(scoped, "{{sections}}", new Map(), "x.json")).toContain(
    '<li><code>data/static/users.yml:3</code> - admin123 <span class="tag warn">outside the configured scope</span></li><li><code>routes/login.ts:9</code> - logs in</li>',
  );
});
