import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const lines = (items: { rule: string; severity: string; path?: string; range?: { start: { line: number } } }[] | undefined) =>
  items?.map((f) => [f.rule, f.severity, f.path, f.range?.start.line]);
const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:jwt-algorithm-allowlist" });

test("flags jwt.verify and expressJwt calls without an algorithms allowlist", async () => {
  const { result, error } = await run({
    "auth.ts": "jwt.verify(token, key, (err: Error | null) => {})\nexport const guard = () => expressJwt(({ secret: key }) as any)\n",
  });
  expect(error).toBeUndefined();
  expect(result?.items.map((f) => [f.rule, f.severity, f.path, f.range?.start.line])).toEqual([
    ["V9.1.2", "error", "auth.ts", 1],
    ["V9.1.2", "error", "auth.ts", 2],
  ]);
});

test("passes calls that pin the algorithms, even across lines", async () => {
  const { result } = await run({
    "auth.ts": "jwt.verify(token, key, {\n  algorithms: ['RS256'],\n})\nexpressjwt({ secret: key, algorithms: ['HS256'] })\n",
  });
  expect(result?.items).toEqual([]);
});

test("sees through casts and const options, and skips options it cannot see", async () => {
  const { result } = await run({
    "auth.ts": "const opts = { algorithms: ['RS256'] }\njwt.verify(token, key, opts)\njwt.verify(token, key, loadOptions())\nexport const g = () => expressJwt(({ secret: key }) as any)\n",
  });
  expect(lines(result?.items)).toEqual([["V9.1.2", "error", "auth.ts", 4]]);
});

test("treats a callback held in a const as a callback, not as options", async () => {
  const { result } = await run({ "auth.ts": "const done = (err: Error | null) => {}\njwt.verify(token, key, done)\n" });
  expect(result?.items.map((f) => [f.severity, f.range?.start.line])).toEqual([["error", 2]]);
});
