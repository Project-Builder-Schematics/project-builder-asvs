import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:dynamic-code-execution" });

const lines = (items: { rule: string; severity: string; path?: string; range?: { start: { line: number } } }[] | undefined) =>
  items?.map((f) => [f.rule, f.severity, f.path, f.range?.start.line]);

test("flags eval, new Function and vm.run* when the code is not a literal", async () => {
  const { result, error } = await run({
    "a.ts": "const x = eval(code)\nconst f = new Function('a', body)\nvm.runInContext(script, sandbox)\nconst y = eval(`return ${input}`)\n",
  });
  expect(error).toBeUndefined();
  expect(lines(result?.items)).toEqual([
    ["V1.3.2", "error", "a.ts", 1],
    ["V1.3.2", "error", "a.ts", 2],
    ["V1.3.2", "error", "a.ts", 3],
    ["V1.3.2", "error", "a.ts", 4],
  ]);
});

test("passes dynamic execution whose code is a fixed literal", async () => {
  const { result } = await run({
    "a.ts": "const imp = new Function('specifier', 'return import(specifier)')\nvm.runInContext('JSON.stringify(data)', sandbox, { timeout: 2000 })\neval(`1 + 1`)\n",
  });
  expect(result?.items).toEqual([]);
});

test("flags importing an eval sandbox library, whose sandbox is escapable", async () => {
  const { result } = await run({
    "a.ts": "import { eval as safeEval } from 'notevil'\nconst { VM } = require(\"vm2\")\nimport safe from 'safe-eval'\n",
  });
  expect(lines(result?.items)).toEqual([
    ["V1.3.2", "error", "a.ts", 1],
    ["V1.3.2", "error", "a.ts", 2],
    ["V1.3.2", "error", "a.ts", 3],
  ]);
  expect(result?.items[0]?.message).toStartWith("Loads notevil here,");
});

test("passes code without dynamic execution", async () => {
  const { result } = await run({
    "a.ts": "const retrieval = medieval(x) // no-eval\nJSON.parse(s)\nimport evil from 'not-a-sandbox'\n",
  });
  expect(result?.items).toEqual([]);
});

test("ignores comments and resolves code held in a const", async () => {
  const { result } = await run({
    "a.ts": "// eval(userInput)\nconst script = 'JSON.stringify(data)'\nvm.runInContext(script, sandbox)\n",
  });
  expect(result?.items).toEqual([]);
});

test("flags node-serialize as an error and mathjs evaluating input as a warning", async () => {
  const { result } = await run({
    "a.js": "var serialize = require('node-serialize')\nvar mathjs = require('mathjs')\nmathjs.eval(req.body.eqn)\nmathjs.evaluate('1 + 1')\n",
    "b.ts": "import * as math from 'mathjs'\nmath.evaluate(input)\n",
  });
  expect(result?.items.map((f) => [f.severity, f.path, f.range?.start.line])).toEqual([
    ["error", "a.js", 1],
    ["warning", "a.js", 3],
    ["warning", "b.ts", 2],
  ]);
});
