import { NodeKind, resolve, scan } from "../lib/scan.ts";
import type { Node } from "ts-morph";
import type { Input, Result } from "./schema.generated.ts";

const QUERY = /^(req|request|ctx|ctx\.request)\.query$/;
const SENSITIVE = /password|passwd|^pwd$|^pass$|token|secret|api_?key|^session_?id$|^otp$/i;
const MESSAGE = "Sensitive value read from the query string, which ends up in logs and history; send it in the body or a header.";

// `req.query`, a const holding it, or `query` destructured from the request.
const isQuery = (node: Node): boolean => {
  if (QUERY.test(resolve(node).getText())) return true;
  if (!NodeKind.isIdentifier(node)) return false;
  return (node.getSymbol()?.getDeclarations() ?? []).some((d) =>
    NodeKind.isBindingElement(d) && (d.getPropertyNameNode() ?? d.getNameNode()).getText() === "query");
};

// The name of the variable a read value is stored in, through casts.
const storedAs = (node: Node): string | undefined => {
  let current = node.getParent();
  while (current !== undefined && (NodeKind.isAsExpression(current) || NodeKind.isParenthesizedExpression(current))) {
    current = current.getParent();
  }
  return NodeKind.isVariableDeclaration(current) ? current.getName() : undefined;
};

export default async (_input: Input): Promise<Result> => ({
  items: await scan("V14.2.1", (node) => {
    const names: (string | undefined)[] = [];
    if (NodeKind.isPropertyAccessExpression(node) && isQuery(node.getExpression())) {
      names.push(node.getName(), storedAs(node));
    } else if (NodeKind.isElementAccessExpression(node) && isQuery(node.getExpression())) {
      const key = node.getArgumentExpression();
      names.push(key !== undefined && NodeKind.isStringLiteral(key) ? key.getLiteralValue() : undefined, storedAs(node));
    } else if (NodeKind.isBindingElement(node)) {
      const initializer = node.getFirstAncestor(NodeKind.isVariableDeclaration)?.getInitializer();
      if (initializer !== undefined && isQuery(initializer)) names.push((node.getPropertyNameNode() ?? node.getNameNode()).getText());
    }
    return names.some((n) => n !== undefined && SENSITIVE.test(n)) ? { severity: "error", message: MESSAGE } : undefined;
  }),
});
