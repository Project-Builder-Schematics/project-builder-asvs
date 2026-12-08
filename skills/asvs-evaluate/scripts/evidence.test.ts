import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "evidence.ts");
const scratch = mkdtempSync(join(tmpdir(), "asvs-evidence-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

// A builder that reports its version and records the arguments of every other call.
const bin = join(scratch, "bin");
const calls = join(scratch, "calls.txt");
mkdirSync(bin);
writeFileSync(
  join(bin, "builder"),
  `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "builder version v0.48.0"; exit 0; fi\necho "$@" >> "${calls}"\necho '{"result":{"role":"evaluation","findings":[]}}'\n`,
);
chmodSync(join(bin, "builder"), 0o755);

// An npm whose registry holds @pbuilder/asvs 0.1.2 and 0.1.3, and bare-pack 1.0.0 with no asvs table.
const table = JSON.stringify({ standard: "OWASP ASVS 5.0.0", evaluations: { "default:check": ["V1.2.4"] } });
writeFileSync(
  join(bin, "npm"),
  `#!/bin/sh\ncase "$2 $3" in\n  "@pbuilder/asvs version") echo '"0.1.3"' ;;\n  "@pbuilder/asvs@^0.1.0 version") echo '["0.1.2","0.1.3"]' ;;\n  "@pbuilder/asvs@0.1.2 asvs"|"@pbuilder/asvs@0.1.3 asvs") echo '${table}' ;;\n  "bare-pack version") echo '"1.0.0"' ;;\nesac\n`,
);
chmodSync(join(bin, "npm"), 0o755);

const target = join(scratch, "target");
mkdirSync(target);
writeFileSync(join(target, "a.js"), "module.exports = 1;\n");

const pack = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "project-builder.json"), "{}");
  writeFileSync(join(dir, "controls.json"), JSON.stringify({ standard: "OWASP ASVS 5.0.0", evaluations: { "default:check": ["V1.2.4"] } }));
  return dir;
};

const run = (...args: string[]) => {
  rmSync(calls, { force: true });
  const proc = Bun.spawnSync(["bun", script, ...(args.length === 1 ? ["--pack", args[0]] : args), "--target", target], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    stderr: "pipe",
  });
  return { code: proc.exitCode, stderr: proc.stderr.toString(), report: JSON.parse(proc.stdout.toString() || "{}"), args: existsSync(calls) ? readFileSync(calls, "utf8").trim() : "" };
};

describe("evidence", () => {
  test("an installed package runs with the SDK linked beside it", () => {
    const installed = join(scratch, "cache/npm/@pbuilder/asvs/0.1.2");
    const sdk = join(installed, "node_modules/@pbuilder/sdk");
    mkdirSync(sdk, { recursive: true });
    const result = run(pack(join(installed, "package")));
    expect(result.code).toBe(0);
    expect(result.args).toBe(`validate --manifest ${join(installed, "package")} --sdk-root ${sdk} default:check --output=json`);
    expect(result.report.requirements.find((r: { id: string }) => r.id === "V1.2.4").status).toBe("pass");
  });

  test("a pack with no SDK beside it leaves the SDK to builder", () => {
    const source = pack(join(scratch, "source"));
    const result = run(source);
    expect(result.code).toBe(0);
    expect(result.args).toBe(`validate --manifest ${source} default:check --output=json`);
    expect(result.report.requirements.find((r: { id: string }) => r.id === "V1.2.4").status).toBe("pass");
  });

  test("a published library runs through validate --fetch at the version whose table it read", () => {
    const result = run("--library", "@pbuilder/asvs", "--exclude", "test/**");
    expect(result.code).toBe(0);
    expect(result.args).toBe("validate --fetch --output=json @pbuilder/asvs@0.1.3:check --exclude=test/**");
    expect(result.report.requirements.find((r: { id: string }) => r.id === "V1.2.4").status).toBe("pass");
  });

  test("a range resolves to its lowest version, as builder sync picks it", () => {
    expect(run("--library", "@pbuilder/asvs@^0.1.0").args).toBe("validate --fetch --output=json @pbuilder/asvs@0.1.2:check");
  });

  test("a library that publishes no asvs table stops the run", () => {
    const result = run("--library", "bare-pack");
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("asvs: bare-pack@1.0.0 publishes no asvs table");
  });

  test("--pack and --library together stop the run", () => {
    const result = run("--library", "@pbuilder/asvs", "--pack", join(scratch, "source"));
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("asvs: give --pack or --library, not both");
  });
});
