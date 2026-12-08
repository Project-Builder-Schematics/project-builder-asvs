import { args, callee, hasSpread, isObjectLiteral, NodeKind, property, resolve, scan } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

// Where each verifier takes its options: jwt.verify(token, key, options?, callback?),
// expressJwt(options).
const OPTIONS_FROM: Record<string, number> = { "jwt.verify": 2, "jsonwebtoken.verify": 2, expressJwt: 0, expressjwt: 0 };

export default async (_input: Input): Promise<Result> => ({
  items: await scan("V9.1.2", (node) => {
    const from = OPTIONS_FROM[callee(node) ?? ""];
    if (from === undefined) return undefined;
    const candidates = args(node).slice(from).map(resolve)
      .filter((a) => !NodeKind.isArrowFunction(a) && !NodeKind.isFunctionExpression(a));
    // An options value it cannot see might hold the allowlist: stay silent.
    if (candidates.some((a) => !isObjectLiteral(a) || hasSpread(a))) return undefined;
    if (candidates.some((a) => property(a, "algorithms") !== undefined)) return undefined;
    return {
      severity: "error",
      message: "JWT verification without an algorithms allowlist; pass `algorithms` so 'none' and key confusion are refused.",
    };
  }),
});
