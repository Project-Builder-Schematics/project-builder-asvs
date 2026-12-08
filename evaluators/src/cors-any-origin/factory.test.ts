import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:cors-any-origin" });

test("flags a CORS origin that reflects any request origin as an error", async () => {
  const { result, error } = await run({ "server.ts": "app.use(cors({ origin: true, credentials: true }))\n" });
  expect(error).toBeUndefined();
  expect(result?.items.map((f) => [f.rule, f.severity, f.path])).toEqual([["V3.4.2", "error", "server.ts"]]);
});

test("warns on a wildcard origin, which ASVS allows only for responses without sensitive data", async () => {
  const { result } = await run({ "server.ts": "app.use(cors())\napp.use(cors({ origin: '*' }))\n" });
  expect(result?.items.map((f) => [f.severity, f.range?.start.line])).toEqual([
    ["warning", 1],
    ["warning", 2],
  ]);
});

test("passes an allowlisted origin", async () => {
  const { result } = await run({ "server.ts": "app.use(cors({ origin: ['https://app.example.com'] }))\n" });
  expect(result?.items).toEqual([]);
});

test("follows an origin held in a const", async () => {
  const { result } = await run({ "server.ts": "const allowAll = true\napp.use(cors({ origin: allowAll }))\n" });
  expect(result?.items.map((f) => [f.severity, f.range?.start.line])).toEqual([["error", 2]]);
});
