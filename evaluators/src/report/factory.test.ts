import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import controls from "../controls.json" with { type: "json" };
import evidenceFactory from "../evidence/factory.ts";
import weakHash from "../weak-hash/factory.ts";
import factory from "./factory.ts";

const quiet = { factory: () => ({ items: [] }), role: "evaluation" as const };
const children = {
  ...Object.fromEntries(Object.keys(controls.evaluations).map((name) => [name, quiet])),
  "default:weak-hash": { factory: weakHash, role: "evaluation" as const },
  "default:evidence": { factory: evidenceFactory },
};
const run = (seed: Record<string, string>, input = {}) =>
  runFactoryForTest(factory, { config: "asvs.config.json", include: "", exclude: "", refresh: false, ...input }, {
    seed,
    children: children as never,
  });
const evidence = (status: string) => JSON.stringify({
  standard: "OWASP ASVS 5.0.0", level: 1, scope: { include: [], exclude: [] }, scanned: 3, coverage: { covered: 1, total: 2 },
  requirements: [
    { id: "V11.4.1", chapter: "Cryptography", description: "approved hashes", status, source: "cli", evaluations: ["default:weak-hash"], findings: [] },
    { id: "V6.2.1", chapter: "Authentication", description: "password length", status: "uncovered", source: null },
  ],
});
const judgments = JSON.stringify({
  "V6.2.1": { verdict: "fail", confidence: "high", evidence: ["routes/register.ts:12 - no length check"], rationale: "read the flow" },
});
const json = (tree: Map<string, string>, path: string) => JSON.parse(tree.get(path)!);

test("merges evidence.json and judgments.json into the JSON, HTML and Markdown reports", async () => {
  const { tree, error } = await run({
    "package.json": JSON.stringify({ name: "shop" }),
    "reports/asvs/evidence.json": evidence("pass"),
    "reports/asvs/judgments.json": judgments,
  });
  expect(error).toBeUndefined();
  const report = json(tree, "reports/asvs/asvs-L1.json");
  expect(report.target).toBe("shop");
  expect(report.requirements.map((r: { id: string; verdict: string; source: string }) => [r.id, r.verdict, r.source])).toEqual([
    ["V11.4.1", "pass", "cli"],
    ["V6.2.1", "fail", "llm"],
  ]);
  expect(tree.get("reports/asvs/asvs-L1.html")).toContain("Security requirements report: <em>shop</em>");
  expect(tree.get("reports/asvs/asvs-L1.md")).toContain("## Fix (1)");
  expect(tree.has("reports/asvs/evidence.json")).toBe(false);
});

test("without judgments every requirement the evaluators leave open is not-judged", async () => {
  const { tree } = await run({ "reports/asvs/evidence.json": evidence("pass") });
  const report = json(tree, "reports/asvs/asvs-L1.json");
  expect(report.target).toBe("project");
  expect(report.verdictTotals).toEqual({ cli: { pass: 1 }, none: { "not-judged": 1 } });
});

test("runs the evidence generator first when evidence.json is missing", async () => {
  const { tree, error } = await run({ "lib/a.ts": "crypto.createHash('md5')\n", "reports/asvs/judgments.json": judgments });
  expect(error).toBeUndefined();
  expect(tree.has("reports/asvs/evidence.json")).toBe(true);
  const report = json(tree, "reports/asvs/asvs-L1.json");
  expect(report.requirements.find((r: { id: string }) => r.id === "V11.4.1")).toMatchObject({ verdict: "fail", source: "cli" });
  expect(report.coverage).toEqual({ covered: 9, total: 70 });
});

test("refresh runs the evidence generator again over an existing evidence.json", async () => {
  const { tree } = await run({ "reports/asvs/evidence.json": evidence("pass"), "lib/a.ts": "crypto.createHash('md5')\n" }, { refresh: true });
  expect(json(tree, "reports/asvs/asvs-L1.json").coverage.total).toBe(70);
});

test("a judgments.json that is not valid JSON stops the run and names the file", async () => {
  const { error } = await run({ "reports/asvs/evidence.json": evidence("pass"), "reports/asvs/judgments.json": "{ nope" });
  expect(String(error)).toContain("reports/asvs/judgments.json is not valid JSON");
});
