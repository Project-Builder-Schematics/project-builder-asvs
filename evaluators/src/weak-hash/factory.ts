import { query } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

const WEAK = /^(md4|md5|sha-?1)$/i;
const PACKAGES = new Set(["md5", "js-md5", "sha1"]);

export default async (_input: Input): Promise<Result> => ({
  items: await query("V11.4.1", async (file) => {
    const loads = [
      ...(await file.getImports()).map(({ from, line, column }) => ({ module: from, line, column })),
      ...(await file.calls("require")).map(({ args, line, column }) => ({ module: args[0]?.value, line, column })),
    ];
    const packages = loads.filter(({ module }) => typeof module === "string" && PACKAGES.has(module)).map(({ module, line, column }) => ({
      line, column, severity: "error" as const,
      message: `Uses the ${module} package, a disallowed hash function; use SHA-256 or stronger, and a password KDF for passwords.`,
    }));
    const hashes = (await file.calls()).flatMap(({ callee, args: [algorithm], line, column }) => {
      const name = algorithm?.value;
      return /(^|\.)create(Hash|Hmac)$/.test(callee) && typeof name === "string" && WEAK.test(name)
        ? [{ line, column, severity: "error" as const, message: `Disallowed hash function ${name.toUpperCase()}; use SHA-256 or stronger, and a password KDF for passwords.` }]
        : [];
    });
    return [...packages, ...hashes];
  }),
});
