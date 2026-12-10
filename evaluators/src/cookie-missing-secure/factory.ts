import { args, callee, hasSpread, isFixedString, isObjectLiteral, NodeKind, property, resolve, scan, SyntaxKind } from "../lib/scan.ts";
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

// Cookies a browser script sets: `put` or `set` on a receiver named like a cookie store
// (ngx-cookie, ngx-cookie-service, js-cookie). ngx-cookie-service also takes `secure` as its
// sixth positional argument. A script cannot set HttpOnly, so only Secure is checked.
const CLIENT_SETTER = /(^|\.)\w*cookies?\w*\.(put|set)$/i;
const clientSecureOf = (call: Parameters<typeof args>[0]) => {
  const [, , options, , , secure] = args(call);
  if (secure !== undefined) return resolve(secure).getKind() === SyntaxKind.FalseKeyword ? "false" : "ok";
  return options === undefined || isObjectLiteral(options) ? secureOf(options) : "unknown";
};

// `document.cookie = "..."` written as text the scan can read: a literal, a template or a
// concatenation that holds at least one literal part.
const STRING_KINDS = [SyntaxKind.StringLiteral, SyntaxKind.NoSubstitutionTemplateLiteral, SyntaxKind.TemplateExpression];
const cookieText = (node: Parameters<typeof resolve>[0]): boolean => {
  const value = resolve(node);
  if (STRING_KINDS.includes(value.getKind())) return true;
  return NodeKind.isBinaryExpression(value) && value.getOperatorToken().getKind() === SyntaxKind.PlusToken &&
    (cookieText(value.getLeft()) || cookieText(value.getRight()));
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
    if (CLIENT_SETTER.test(name) && args(node).length >= 2) {
      const secure = clientSecureOf(node);
      return secure === "missing" || secure === "false" ? { severity: "error", message: NOT_SECURE } : undefined;
    }
    if (NodeKind.isBinaryExpression(node) && node.getOperatorToken().getKind() === SyntaxKind.EqualsToken &&
      node.getLeft().getText() === "document.cookie" && cookieText(node.getRight()) && !/secure/i.test(node.getRight().getText())) {
      return { severity: "error", message: "Cookie written to document.cookie without the Secure attribute; add `; Secure`." };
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
