import { args, callee, isObjectLiteral, property, resolve, scan, SyntaxKind } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

// ASVS V3.4.2 allows a wildcard origin for responses without sensitive data, so a
// wildcard is a warning for the agent to judge; reflecting any origin is an error.
export default async (_input: Input): Promise<Result> => ({
  items: await scan("V3.4.2", (node) => {
    if (callee(node) !== "cors") return undefined;
    const [options] = args(node);
    if (options !== undefined && !isObjectLiteral(options)) return undefined;
    const origin = property(options, "origin");
    if (origin !== undefined && resolve(origin).getKind() === SyntaxKind.TrueKeyword) {
      return { severity: "error", message: "CORS reflects any request origin; validate the Origin against an allowlist." };
    }
    if (origin === undefined || resolve(origin).getText().slice(1, -1) === "*") {
      return { severity: "warning", message: "CORS allows any origin (*); acceptable only if no response carries sensitive data." };
    }
    return undefined;
  }),
});
