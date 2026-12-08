import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import controls from "../controls.json" with { type: "json" };
import weakHash from "../weak-hash/factory.ts";
import factory from "./factory.ts";

const quiet = { factory: () => ({ items: [] }), role: "evaluation" as const };
const failing = {
  factory: () => {
    throw new Error("boom");
  },
  role: "evaluation" as const,
};
const children = (overrides: Record<string, unknown> = {}) => ({
  ...Object.fromEntries(Object.keys(controls.evaluations).map((name) => [name, quiet])),
  "default:weak-hash": { factory: weakHash, role: "evaluation" as const },
  ...overrides,
});
const run = (seed: Record<string, string>, input = {}, overrides = {}) =>
  runFactoryForTest(factory, { config: "asvs.config.json", include: "", exclude: "", ...input }, {
    seed,
    children: children(overrides) as never,
  });
const evidence = (tree: Map<string, string>, path = "reports/asvs/evidence.json") => JSON.parse(tree.get(path)!);
const req = (doc: { requirements: { id: string }[] }, id: string) => doc.requirements.find((r) => r.id === id) as Record<string, unknown>;

test("grades each level 1 requirement from the evaluators and writes evidence.json", async () => {
  const { tree, error } = await run({ "lib/a.ts": "crypto.createHash('md5')\n" });
  expect(error).toBeUndefined();
  const doc = evidence(tree);
  expect(doc.level).toBe(1);
  expect(doc.coverage).toEqual({ covered: 9, total: 70 });
  expect(doc.scanned).toBe(1);
  expect(req(doc, "V11.4.1")).toMatchObject({ status: "fail", source: "cli", evaluations: ["default:weak-hash"] });
  expect((req(doc, "V11.4.1").findings as { path: string }[]).map((f) => f.path)).toEqual(["lib/a.ts"]);
  expect(req(doc, "V1.2.4")).toMatchObject({ status: "pass", source: "cli" });
  expect(req(doc, "V6.2.1")).toMatchObject({ status: "uncovered", source: null });
  expect(doc.summary.fail).toBe(1);
});

test("reads level, scope and output from asvs.config.json", async () => {
  const config = { level: 2, exclude: ["legacy/**"], output: "out/security" };
  const { tree } = await run({
    "asvs.config.json": JSON.stringify(config),
    "lib/a.ts": "crypto.createHash('sha256')\n",
    "legacy/old.ts": "crypto.createHash('md5')\n",
  });
  const doc = evidence(tree, "out/security/evidence.json");
  expect(doc.level).toBe(2);
  expect(doc.scope).toEqual({ include: [], exclude: ["legacy/**"] });
  expect(doc.scanned).toBe(1);
  expect(req(doc, "V11.4.1")).toMatchObject({ status: "pass" });
  expect(doc.coverage.total).toBeGreaterThan(70);
});

test("the include and exclude inputs add one glob each to the config's lists", async () => {
  const { tree } = await run(
    {
      "asvs.config.json": JSON.stringify({ include: ["src/**"] }),
      "src/a.ts": "crypto.createHash('md5')\n",
      "src/gen/b.ts": "crypto.createHash('md5')\n",
      "scripts/c.ts": "crypto.createHash('md5')\n",
    },
    { exclude: "src/gen/**" },
  );
  const doc = evidence(tree);
  expect(doc.scope).toEqual({ include: ["src/**"], exclude: ["src/gen/**"] });
  expect(doc.scanned).toBe(1);
  expect((req(doc, "V11.4.1").findings as { path: string }[]).map((f) => f.path)).toEqual(["src/a.ts"]);
});

test("a requirement whose evaluator could not run is an error, not a pass", async () => {
  const { tree } = await run({ "lib/a.ts": "x\n" }, {}, { "default:sql-interpolated-query": failing });
  const doc = evidence(tree);
  expect(req(doc, "V1.2.4")).toMatchObject({ status: "error", errored: ["default:sql-interpolated-query"] });
});

test("with no JS or TS file in scope the covered requirements are not-scanned", async () => {
  const { tree } = await run({ "app.py": "print(1)\n" });
  expect(req(evidence(tree), "V11.4.1")).toMatchObject({ status: "not-scanned" });
});

test("a second run replaces the evidence a previous run wrote", async () => {
  const { tree, error } = await run({ "reports/asvs/evidence.json": "{}", "lib/a.ts": "x\n" });
  expect(error).toBeUndefined();
  expect(evidence(tree).level).toBe(1);
});

test("an invalid config stops the run and names the problem", async () => {
  const { error } = await run({ "asvs.config.json": JSON.stringify({ level: 4 }) });
  expect(String(error)).toContain('asvs.config.json: "level" must be 1, 2 or 3');
});
