import { args, isFixedString, NodeKind, resolve, scan, SyntaxKind } from "../lib/scan.ts";
import type { Node } from "ts-morph";
import type { Input, Result } from "./schema.generated.ts";

// Text built with `${...}` or `+` from something other than constants, directly or through
// a variable. Bound parameters ($1, ?, :name) leave the text a fixed literal.
const built = (text: Node) => {
  const value = resolve(text);
  return (NodeKind.isTemplateExpression(value) ||
    (NodeKind.isBinaryExpression(value) && value.getOperatorToken().getKind() === SyntaxKind.PlusToken)) &&
    !isFixedString(value);
};

export default async (_input: Input): Promise<Result> => ({
  items: await scan("V1.2.4", (node) => {
    // MongoDB runs a `$where` string as JavaScript against every document.
    if (NodeKind.isPropertyAssignment(node) && node.getName().replace(/^["']|["']$/g, "") === "$where") {
      const value = node.getInitializer();
      return value !== undefined && built(value)
        ? { severity: "error", message: "MongoDB $where built from values that are not constants; use query operators instead." }
        : undefined;
    }
    if (!NodeKind.isCallExpression(node)) return undefined;
    const target = node.getExpression();
    if (!NodeKind.isPropertyAccessExpression(target) || !["query", "raw"].includes(target.getName())) return undefined;
    const [text] = args(node);
    return text !== undefined && built(text)
      ? { severity: "error", message: "Database query built by interpolating or concatenating values; use bound parameters." }
      : undefined;
  }),
});
