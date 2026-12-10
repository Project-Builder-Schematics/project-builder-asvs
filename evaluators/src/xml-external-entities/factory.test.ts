import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:xml-external-entities" });
const lines = (items: { rule: string; severity: string; path?: string; range?: { start: { line: number } } }[] | undefined) =>
  items?.map((f) => [f.rule, f.severity, f.path, f.range?.start.line]);

test("flags parser options that resolve entities or load DTDs", async () => {
  const { result, error } = await run({
    "a.ts": "libxml.parseXml(data, { noent: true })\nconst o = { dtdload: true }\nconst flags = XML_PARSE_NOENT | libxml2.XML_PARSE_DTDLOAD\n",
  });
  expect(error).toBeUndefined();
  expect(lines(result?.items)).toEqual([
    ["V1.5.1", "error", "a.ts", 1],
    ["V1.5.1", "error", "a.ts", 2],
    ["V1.5.1", "error", "a.ts", 3],
    ["V1.5.1", "error", "a.ts", 3],
  ]);
});

test("passes restrictive parser options and mentions in comments", async () => {
  const { result } = await run({ "a.ts": "libxml.parseXml(data, { noent: false })\n// never set noent: true\n" });
  expect(result?.items).toEqual([]);
});

test("skips a file it cannot parse and still checks the others", async () => {
  const { result, error } = await run({ "broken.ts": "const r = /unterminated\n", "a.ts": "parse(data, { noent: true })\n" });
  expect(error).toBeUndefined();
  expect(lines(result?.items)).toEqual([["V1.5.1", "error", "a.ts", 1]]);
});

test("names the option or flag in each message, so two on one line read apart", async () => {
  const { result } = await run({ "a.ts": "libxml.parseXml(data, { noent: true })\nconst flags = XML_PARSE_NOENT | libxml2.XML_PARSE_DTDLOAD\n" });
  expect(result?.items.map((f) => f.message.split(" ")[0])).toEqual(["noent", "XML_PARSE_NOENT", "XML_PARSE_DTDLOAD"]);
});
