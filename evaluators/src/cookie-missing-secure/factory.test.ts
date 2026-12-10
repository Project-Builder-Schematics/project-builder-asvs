import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:cookie-missing-secure" });
const lines = (items: { rule: string; severity: string; path?: string; range?: { start: { line: number } } }[] | undefined) =>
  items?.map((f) => [f.rule, f.severity, f.path, f.range?.start.line]);

test("flags res.cookie without options or without secure", async () => {
  const { result, error } = await run({
    "a.ts": "res.cookie('__Host-token', token)\nres.cookie('__Secure-t', t, { httpOnly: true })\nres.cookie('__Host-x', x, { secure: false })\n",
  });
  expect(error).toBeUndefined();
  expect(lines(result?.items)).toEqual([
    ["V3.3.1", "error", "a.ts", 1],
    ["V3.3.1", "error", "a.ts", 2],
    ["V3.3.1", "error", "a.ts", 3],
  ]);
});

test("warns when a secure cookie's name has no __Host- or __Secure- prefix", async () => {
  const { result } = await run({ "a.ts": "res.cookie('token', t, { secure: true, httpOnly: true })\n" });
  expect(lines(result?.items)).toEqual([["V3.3.1", "warning", "a.ts", 1]]);
});

test("flags session middleware whose cookie is not secure", async () => {
  const { result } = await run({
    "a.ts": "app.use(session({ secret: s }))\napp.use(session({ secret: s, cookie: { secure: false } }))\n",
  });
  expect(lines(result?.items)).toEqual([
    ["V3.3.1", "error", "a.ts", 1],
    ["V3.3.1", "error", "a.ts", 2],
  ]);
});

test("passes secure prefixed cookies, options from a const, and options it cannot see", async () => {
  const { result } = await run({
    "a.ts": "const opts = { secure: true }\nres.cookie('__Host-t', t, opts)\nres.cookie('__Host-u', u, buildOptions())\napp.use(session({ cookie: { secure: isProd } }))\n// res.cookie('x', y)\n",
  });
  expect(result?.items).toEqual([]);
});

test("flags cookies set from the browser without secure", async () => {
  const { result } = await run({
    "a.ts": [
      "this.cookieService.put('token', auth.token, { expires })",
      "this.cookieService.put('token', data.token)",
      "Cookies.set('theme', 'dark', { secure: false })",
      "this.cookies.set('token', t, 7, '/', undefined, false)",
      "document.cookie = 'token=' + t + '; path=/'",
      "document.cookie = `lang=${lang}; Secure`",
      "this.cookieService.put('token', t, { secure: true })",
      "this.cookieService.set('token', t, 7, '/', undefined, true)",
      "settings.set('token', t)",
      "document.cookie = header",
    ].join("\n") + "\n",
  });
  expect(lines(result?.items)).toEqual([
    ["V3.3.1", "error", "a.ts", 1],
    ["V3.3.1", "error", "a.ts", 2],
    ["V3.3.1", "error", "a.ts", 3],
    ["V3.3.1", "error", "a.ts", 4],
    ["V3.3.1", "error", "a.ts", 5],
  ]);
});
