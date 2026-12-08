import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:secrets-in-query" });
const lines = (items: { rule: string; severity: string; path?: string; range?: { start: { line: number } } }[] | undefined) =>
  items?.map((f) => [f.rule, f.severity, f.path, f.range?.start.line]);

test("flags passwords, tokens and keys read from the query string", async () => {
  const { result, error } = await run({
    "a.ts": "const p = req.query.current\nconst n = req.query.newPassword\nconst t = req.query['access_token']\nconst { apiKey, page } = req.query\n",
  });
  expect(error).toBeUndefined();
  expect(lines(result?.items)).toEqual([
    ["V14.2.1", "error", "a.ts", 2],
    ["V14.2.1", "error", "a.ts", 3],
    ["V14.2.1", "error", "a.ts", 4],
  ]);
});

test("passes sensitive values read from the body or headers, and harmless query fields", async () => {
  const { result } = await run({
    "a.ts": "const p = req.body.password\nconst t = req.headers.authorization\nconst q = req.query.q\nconst { page, sort } = req.query\n",
  });
  expect(result?.items).toEqual([]);
});

test("follows a destructured or aliased query object and the variable a value is stored in", async () => {
  const { result } = await run({
    "a.ts": "export const h = ({ query }: Request) => {\n  const currentPassword = query.current as string\n  const page = query.page\n}\nconst q = req.query\nconst resetToken = q.t\n",
  });
  expect(lines(result?.items)).toEqual([
    ["V14.2.1", "error", "a.ts", 2],
    ["V14.2.1", "error", "a.ts", 6],
  ]);
});
