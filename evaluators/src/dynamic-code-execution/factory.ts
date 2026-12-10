import { args, callee, isFixedString, moduleOf, NodeKind, origin, scan } from "../lib/scan.ts";
import type { Input, Result } from "./schema.generated.ts";

// Libraries that evaluate code inside a JavaScript sandbox; each has published escapes.
const SANDBOXES = new Set(["notevil", "safe-eval", "static-eval", "vm2"]);

export default async (_input: Input): Promise<Result> => ({
  items: await scan("V1.3.2", (node) => {
    const name = callee(node) ?? "";
    const isFunction = name === "Function";
    if (isFunction || name === "eval" || /(^|\.)runIn(New|This)?Context$/.test(name)) {
      // The code arguments: every one for Function (parameters and body), the first for
      // eval and vm.run*. Fixed strings cannot carry attacker input.
      const code = isFunction ? args(node) : args(node).slice(0, 1);
      if (code.every(isFixedString)) return undefined;
      return {
        severity: "error",
        message: `Dynamic code execution (${isFunction ? "Function" : name}) of code that is not a fixed literal; avoid it or sanitize every input it runs.`,
      };
    }
    // mathjs runs its own expression language, not JavaScript, and that has had escapes:
    // whether input reaches it safely depends on the version and its configuration.
    const target = NodeKind.isCallExpression(node) ? node.getExpression() : undefined;
    if (NodeKind.isPropertyAccessExpression(target) && ["eval", "evaluate"].includes(target.getName()) &&
      origin(target.getExpression()) === "mathjs" && !args(node).slice(0, 1).every(isFixedString)) {
      return { severity: "warning", message: "mathjs evaluates an expression that is not a fixed literal; check the version and restrict what input it accepts." };
    }
    const module = moduleOf(node);
    if (module === "node-serialize") {
      return { severity: "error", message: "Uses node-serialize, whose unserialize runs functions embedded in its input; parse data with JSON.parse." };
    }
    return module !== undefined && SANDBOXES.has(module)
      ? { severity: "error", message: `Loads ${module} here, a JavaScript eval sandbox with published escapes; check every call that passes it input, and do not evaluate input as code.` }
      : undefined;
  }),
});
