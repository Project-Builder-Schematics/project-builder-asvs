import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:unsafe-html-sink" });
const lines = (items: { rule: string; severity: string; path?: string; range?: { start: { line: number } } }[] | undefined) =>
  items?.map((f) => [f.rule, f.severity, f.path, f.range?.start.line]);

test("flags non-literal values rendered as HTML", async () => {
  const { result, error } = await run({
    "a.ts": "el.innerHTML = q\nel.insertAdjacentHTML('beforeend', q)\ndocument.write(q)\nthis.html = this.sanitizer.bypassSecurityTrustHtml(q)\n",
    "b.tsx": "export const C = ({ q }) => <div dangerouslySetInnerHTML={{ __html: q }} />\n",
    "c.vue": "<template>\n  <p v-html=\"comment\"></p>\n</template>\n",
  });
  expect(error).toBeUndefined();
  expect(lines(result?.items)).toEqual([
    ["V3.2.2", "error", "a.ts", 1],
    ["V3.2.2", "error", "a.ts", 2],
    ["V3.2.2", "error", "a.ts", 3],
    ["V3.2.2", "error", "a.ts", 4],
    ["V3.2.2", "error", "b.tsx", 1],
    ["V3.2.2", "error", "c.vue", 2],
  ]);
});

test("passes fixed markup and text rendering", async () => {
  const { result } = await run({
    "a.ts": "const empty = ''\nel.innerHTML = empty\nel.innerHTML = '<b>Hi</b>'\nel.textContent = q\n// el.innerHTML = q\n",
  });
  expect(result?.items).toEqual([]);
});

test("flags unescaped template output and disabled autoescape, not includes or escaped output", async () => {
  const { result } = await run({
    "views/a.ejs": "<p><%= name %></p>\n<%- include('header') %>\n<td><%- product.description %></td>\n",
    "views/b.hbs": "<p>{{name}}</p>\n<p>{{{bio}}}</p>\n",
    "server.js": "swig.setDefaults({ autoescape: false })\nnunjucks.configure('views', { autoescape: true })\n",
  });
  expect(lines(result?.items)).toEqual([
    ["V3.2.2", "error", "server.js", 1],
    ["V3.2.2", "error", "views/a.ejs", 3],
    ["V3.2.2", "error", "views/b.hbs", 2],
  ]);
});

test("leaves out templates asvs.config.json excludes", async () => {
  const { result } = await run({
    "asvs.config.json": JSON.stringify({ exclude: ["fixtures/**"] }),
    "views/a.ejs": "<%- body %>\n",
    "fixtures/b.ejs": "<%- body %>\n",
  });
  expect(result?.items.map((f) => f.path)).toEqual(["views/a.ejs"]);
});
