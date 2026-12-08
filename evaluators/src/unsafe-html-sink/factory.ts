import { at, type Finding, NodeKind, query, scan, sources, SyntaxKind } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

const MESSAGE = "Value rendered as HTML; render text with textContent or the framework's text binding, or sanitize it.";
const HTML_CALL = /(^|\.)(insertAdjacentHTML|document\.write|document\.writeln|bypassSecurityTrust(Html|Script|Style|Url|ResourceUrl))$/;

type Read = { constant: boolean } | undefined;
const html = (place: { line: number; column: number }, value: Read) =>
  value !== undefined && !value.constant ? [{ ...place, severity: "error" as const, message: MESSAGE }] : [];

export default async (_input: Input): Promise<Result> => {
  const code = await query("V3.2.2", async (file) => [
    ...[...await file.assignments("innerHTML"), ...await file.assignments("outerHTML")]
      .flatMap(({ operator, value, line, column }) => (operator === "=" ? html({ line, column }, value) : [])),
    ...(await file.calls()).flatMap(({ callee, args, line, column }) => (HTML_CALL.test(callee) ? html({ line, column }, args.at(-1)) : [])),
    ...("jsxAttributes" in file ? await file.jsxAttributes("dangerouslySetInnerHTML") : [])
      .flatMap(({ value, line, column }) => html({ line, column }, value?.properties?.find((p) => p.name === "__html"))),
  ]);
  const autoescape = await scan("V3.2.2", (node) =>
    NodeKind.isPropertyAssignment(node) && node.getName() === "autoescape" && node.getInitializer()?.getKind() === SyntaxKind.FalseKeyword
      ? { severity: "error", message: "Template autoescaping is turned off; every value the templates render is HTML." }
      : undefined);
  // Templates are not TypeScript: these constructs always render their value as HTML.
  // EJS `<%- include(...) %>` inserts another template, which is escaped on its own.
  const markup: [string, RegExp][] = [
    ["**/*.vue", /\bv-html\s*=/],
    ["**/*.ejs", /<%-(?!\s*include\b)/],
    ["**/*.{hbs,handlebars}", /\{\{\{/],
  ];
  const templates: Finding[] = [];
  for (const [pattern, sink] of markup) {
    for (const { path, content } of await sources(pattern)) {
      content.split("\n").forEach((text, i) => {
        const column = text.search(sink);
        if (column !== -1) templates.push(at("V3.2.2", path, { severity: "error", message: MESSAGE }, i + 1, column + 1));
      });
    }
  }
  return { items: [...code, ...autoescape, ...templates] };
};
