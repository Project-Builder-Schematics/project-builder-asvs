import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:sql-interpolated-query" });

test("flags a query built from a template literal with interpolation", async () => {
  const { result, error } = await run({
    "routes/login.ts": "const a = 1\nmodels.sequelize.query(`SELECT * FROM Users WHERE email = '${email}'`)\n",
  });
  expect(error).toBeUndefined();
  expect(result?.items).toEqual([
    expect.objectContaining({ rule: "V1.2.4", severity: "error", path: "routes/login.ts", range: { start: { line: 2, column: 1 } } }),
  ]);
});

test("flags a query built by string concatenation", async () => {
  const { result } = await run({ "db.js": "db.query('SELECT * FROM t WHERE id = ' + id)\n" });
  expect(result?.items.map((f) => f.path)).toEqual(["db.js"]);
});

test("passes parameterized queries", async () => {
  const { result } = await run({
    "routes/login.ts": "models.sequelize.query(`SELECT * FROM Users WHERE email = $mail`, { bind: { mail } })\ndb.query('SELECT 1')\n",
  });
  expect(result?.items).toEqual([]);
});

test("flags a query string built in a const, and ignores comments", async () => {
  const { result } = await run({
    "a.ts": "// db.query(`x ${y}`)\nconst sql = `SELECT * FROM t WHERE id = ${id}`\ndb.query(sql)\n",
  });
  expect(result?.items.map((f) => f.range?.start.line)).toEqual([3]);
});

test("passes a query that interpolates only constants", async () => {
  const { result } = await run({
    "repo.ts": [
      'const TABLE = "users"',
      'const STATUS = { DONE: "done" } as const',
      "const COLUMNS = `id, ${TABLE}.name`",
      "db.raw(`select ${COLUMNS} from ${TABLE} where status = '${STATUS.DONE}' and n > ${2}`)",
      "db.raw('select * from ' + TABLE)",
    ].join("\n"),
  });
  expect(result?.items).toEqual([]);
});

test("flags a query that interpolates a constant and a parameter", async () => {
  const { result } = await run({
    "repo.ts": 'const TABLE = "users"\nconst f = (column: string) => db.raw(`select ${column} from ${TABLE}`)\n',
  });
  expect(result?.items.map((f) => f.range?.start.line)).toEqual([2]);
});

test("stops on a const that refers to itself", async () => {
  const { result, error } = await run({ "a.ts": "const q = `select ${q}`\ndb.raw(q)\n" });
  expect(error).toBeUndefined();
  expect(result?.items.map((f) => f.range?.start.line)).toEqual([2]);
});

test("flags a query string built in a var or let that is never reassigned, and a Mongo $where built from input", async () => {
  const { result } = await run({
    "a.js": "var q = \"SELECT * FROM t WHERE login='\" + login + \"'\"\ndb.sequelize.query(q)\nlet r = `x ${y}`\ndb.query(r)\n",
    "b.js": "const f = (t) => ({ $where: `this.stocks > '${t}'` })\n",
  });
  expect(result?.items.map((f) => [f.path, f.range?.start.line])).toEqual([["a.js", 2], ["a.js", 4], ["b.js", 1]]);
});

test("passes a reassigned var it cannot follow and a fixed $where", async () => {
  const { result } = await run({
    "a.js": "var q = `x ${y}`\nq = 'SELECT 1'\ndb.query(q)\n",
    "b.js": "db.find({ $where: 'this.a > 1' })\n",
  });
  expect(result?.items).toEqual([]);
});

test("passes a list of placeholders built by mapping every element to a constant", async () => {
  const { result } = await run({
    "repo.ts": [
      "db.raw(`select ${ids.map(() => 'exists(?)').join(' or ')} as added`, ids)",
      "db.raw(`delete from t where id in (${ids.map(function () { return '?' }).join(', ')})`, ids)",
      "db.raw('values ' + rows.map(() => '(?, ?)').join())",
    ].join("\n") + "\n",
  });
  expect(result?.items).toEqual([]);
});

test("flags a list built by mapping elements to themselves or joining them as they are", async () => {
  const { result } = await run({
    "repo.ts": [
      "db.raw(`select ${columns.map((c) => c).join(', ')} from t`)",
      "db.raw(`select ${columns.map((c) => `\"${c}\"`).join(', ')} from t`)",
      "db.raw(`values ${rows.join(', ')}`)",
      "db.raw(`in (${ids.map(() => '?').join(sep)})`)",
    ].join("\n") + "\n",
  });
  expect(result?.items.map((f) => f.range?.start.line)).toEqual([1, 2, 3, 4]);
});
