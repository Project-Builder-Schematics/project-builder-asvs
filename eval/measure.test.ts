import { describe, expect, test } from "bun:test";
import { score, stripComments } from "./measure.ts";

const run = (verdicts: Record<string, string>) => ({
  requirements: Object.entries(verdicts).map(([id, verdict]) => ({ id, verdict })),
});

describe("score", () => {
  const labels = { fail: [{ id: "A" }, { id: "B" }, { id: "B" }] };
  const adjudication = { C: { verdict: "tp" }, D: { verdict: "fp" } };

  test("recall counts labelled requirements graded fail in each run and lists the misses", () => {
    const result = score(labels, {}, [run({ A: "fail", B: "fail" }), run({ A: "fail", B: "pass" })]);
    expect(result.labelled).toEqual(["A", "B"]);
    expect(result.runs.map((r) => r.recall)).toEqual([1, 0.5]);
    expect(result.missed).toEqual({ B: ["fail", "pass"] });
  });

  test("precision counts labelled and adjudicated-true fails, and keeps unadjudicated fails apart", () => {
    const result = score(labels, adjudication, [run({ A: "fail", C: "fail", D: "fail", E: "fail", F: "pass" })]);
    expect(result.runs[0]).toMatchObject({ fails: 4, trueFails: 2, falseFails: 1, pending: ["E"], precision: 2 / 3 });
  });

  test("an undecidable fail is counted apart and stays out of precision", () => {
    const result = score(labels, { ...adjudication, E: { verdict: "undecidable" } }, [run({ A: "fail", D: "fail", E: "fail" })]);
    expect(result.runs[0]).toMatchObject({ fails: 3, trueFails: 1, falseFails: 1, undecidable: 1, pending: [], precision: 0.5 });
  });

  test("stability is the share of requirements with one verdict in every run; a missing one counts as a change", () => {
    const result = score(labels, {}, [run({ A: "fail", B: "pass", C: "n/a" }), run({ A: "fail", B: "fail" })]);
    expect(result.stability).toEqual({ total: 3, stable: 1, flips: { B: ["pass", "fail"], C: ["n/a", "missing"] } });
  });
});

describe("stripComments", () => {
  test("blanks every comment and keeps lines, columns and code", () => {
    const source = [
      "// Fix for A1 - injection",
      "const re = /a\\/\\/b/; // trailing hint",
      'const url = "http://x"; /* block',
      "   still block */ const t = `// not a comment ${x}`;",
    ].join("\n");
    const out = stripComments("a.js", source);
    expect(out.split("\n").map((l) => l.length)).toEqual(source.split("\n").map((l) => l.length));
    expect(out).not.toMatch(/Fix|hint|block/);
    expect(out).toContain("const re = /a\\/\\/b/;");
    expect(out).toContain('const url = "http://x";');
    expect(out).toContain("const t = `// not a comment ${x}`;");
  });

  test("blanks HTML and EJS comments in templates", () => {
    const source = "<p>\n<!-- Fix for A8\n - CSRF --><%# hint %><b>";
    const out = stripComments("a.html", source);
    expect(out.split("\n").map((l) => l.length)).toEqual(source.split("\n").map((l) => l.length));
    expect(out).not.toMatch(/Fix|CSRF|hint/);
    expect(out).toContain("<b>");
  });
});
