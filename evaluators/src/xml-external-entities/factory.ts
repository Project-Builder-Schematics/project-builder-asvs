import { NodeKind, resolve, scan, SyntaxKind } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

const UNSAFE_OPTIONS = new Set(["noent", "dtdload", "dtdvalid"]);
const UNSAFE_FLAGS = new Set(["XML_PARSE_NOENT", "XML_PARSE_DTDLOAD", "XML_PARSE_DTDVALID"]);
const message = (setting: string) => `${setting} makes the XML parser resolve external entities or load DTDs (XXE); keep both disabled.`;

export default async (_input: Input): Promise<Result> => ({
  items: await scan("V1.5.1", (node) => {
    if (NodeKind.isPropertyAssignment(node) && UNSAFE_OPTIONS.has(node.getName().toLowerCase())) {
      const value = node.getInitializer();
      return value !== undefined && resolve(value).getKind() === SyntaxKind.TrueKeyword ? { severity: "error", message: message(node.getName()) } : undefined;
    }
    const flag = NodeKind.isPropertyAccessExpression(node) ? node.getName()
      : NodeKind.isIdentifier(node) && !NodeKind.isPropertyAccessExpression(node.getParent()) ? node.getText()
      : undefined;
    return flag !== undefined && UNSAFE_FLAGS.has(flag) ? { severity: "error", message: message(flag) } : undefined;
  }),
});
