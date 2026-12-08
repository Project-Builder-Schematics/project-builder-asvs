import { args, at, callee, type Finding, isFixedString, NodeKind, property, scan, sources, SyntaxKind } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

const MESSAGE = "Value rendered as HTML; render text with textContent or the framework's text binding, or sanitize it.";
const HTML_CALL = /(^|\.)(insertAdjacentHTML|document\.write|document\.writeln|bypassSecurityTrust(Html|Script|Style|Url|ResourceUrl))$/;

const html = (value: Parameters<typeof isFixedString>[0] | undefined) =>
  value !== undefined && !isFixedString(value) ? { severity: "error" as const, message: MESSAGE } : undefined;

export default async (_input: Input): Promise<Result> => {
  const code = await scan("V3.2.2", (node) => {
    if (NodeKind.isBinaryExpression(node) && node.getOperatorToken().getKind() === SyntaxKind.EqualsToken) {
      const left = node.getLeft();
      return NodeKind.isPropertyAccessExpression(left) && ["innerHTML", "outerHTML"].includes(left.getName())
        ? html(node.getRight()) : undefined;
    }
    if (HTML_CALL.test(callee(node) ?? "")) return html(args(node).at(-1));
    if (NodeKind.isPropertyAssignment(node) && node.getName() === "autoescape" &&
      node.getInitializer()?.getKind() === SyntaxKind.FalseKeyword) {
      return { severity: "error", message: "Template autoescaping is turned off; every value the templates render is HTML." };
    }
    if (NodeKind.isJsxAttribute(node) && node.getNameNode().getText() === "dangerouslySetInnerHTML") {
      const expression = node.getInitializer();
      return NodeKind.isJsxExpression(expression) ? html(property(expression.getExpression(), "__html")) : undefined;
    }
    return undefined;
  });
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
  return { items: [...code, ...templates] };
};
