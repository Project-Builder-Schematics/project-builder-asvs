import { args, callee, hasSpread, isFixedString, isObjectLiteral, property, resolve, scan, SyntaxKind } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

const SESSION = new Set(["session", "expressSession", "cookieSession"]);
const NOT_SECURE = "Cookie set without the Secure attribute; set `secure: true`.";

// `missing` when the options object is visible and has no `secure`, `false` when it
// says false, `ok` when true or decided at runtime, `unknown` when it cannot be seen.
const secureOf = (options: Parameters<typeof resolve>[0] | undefined) => {
  if (options === undefined) return "missing";
  if (!isObjectLiteral(options)) return "unknown";
  const secure = property(options, "secure");
  if (secure === undefined) return hasSpread(options) ? "unknown" : "missing";
  return resolve(secure).getKind() === SyntaxKind.FalseKeyword ? "false" : "ok";
};

export default async (_input: Input): Promise<Result> => ({
  items: await scan("V3.3.1", (node) => {
    const name = callee(node) ?? "";
    if (/\.cookie$/.test(name) && args(node).length >= 2) {
      const [cookieName, , options] = args(node);
      const secure = secureOf(options);
      if (secure === "missing" || secure === "false") return { severity: "error", message: NOT_SECURE };
      if (secure === "ok" && isFixedString(cookieName) && !/^["'`]__(Host|Secure)-/.test(resolve(cookieName).getText())) {
        return { severity: "warning", message: "Secure cookie without a __Host- or __Secure- name prefix." };
      }
      return undefined;
    }
    if (SESSION.has(name)) {
      const [options] = args(node);
      if (options === undefined || !isObjectLiteral(options) || hasSpread(options)) return undefined;
      const secure = secureOf(property(options, "cookie"));
      if (secure === "missing" || secure === "false") return { severity: "error", message: `Session ${NOT_SECURE}` };
    }
    return undefined;
  }),
});
