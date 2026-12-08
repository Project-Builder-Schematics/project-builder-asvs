import { args, callee, isFixedString, moduleOf, resolve, scan } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

const WEAK = /^(md4|md5|sha-?1)$/i;
const PACKAGES = new Set(["md5", "js-md5", "sha1"]);

export default async (_input: Input): Promise<Result> => ({
  items: await scan("V11.4.1", (node) => {
    const module = moduleOf(node);
    if (module !== undefined && PACKAGES.has(module)) {
      return { severity: "error", message: `Uses the ${module} package, a disallowed hash function; use SHA-256 or stronger, and a password KDF for passwords.` };
    }
    if (!/(^|\.)create(Hash|Hmac)$/.test(callee(node) ?? "")) return undefined;
    const [algorithm] = args(node);
    if (algorithm === undefined || !isFixedString(algorithm)) return undefined;
    const name = resolve(algorithm).getText().slice(1, -1);
    return WEAK.test(name)
      ? { severity: "error", message: `Disallowed hash function ${name.toUpperCase()}; use SHA-256 or stronger, and a password KDF for passwords.` }
      : undefined;
  }),
});
