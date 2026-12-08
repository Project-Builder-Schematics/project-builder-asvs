import { runFactoryForTest } from "@pbuilder/sdk/testing";
import { expect, test } from "bun:test";
import factory from "./factory.ts";

const run = (seed: Record<string, string>) =>
  runFactoryForTest(factory, {}, { seed, role: "evaluation", name: "default:weak-hash" });

test("flags MD5 hashes and SHA-1 HMACs", async () => {
  const { result, error } = await run({
    "lib/a.ts": "crypto.createHash('md5').update(d)\nconst h = crypto.createHmac(\"SHA1\", key)\n",
  });
  expect(error).toBeUndefined();
  expect(result?.items.map((f) => [f.rule, f.severity, f.path, f.range?.start.line])).toEqual([
    ["V11.4.1", "error", "lib/a.ts", 1],
    ["V11.4.1", "error", "lib/a.ts", 2],
  ]);
});

test("passes SHA-256 and stronger", async () => {
  const { result } = await run({ "lib/a.ts": "crypto.createHash('sha256')\ncrypto.createHmac('sha512', k)\n" });
  expect(result?.items).toEqual([]);
});

test("skips minified and vendored files", async () => {
  const { result } = await run({
    "public/lib.min.js": "crypto.createHash('md5')\n",
    "vendor/x.js": "crypto.createHash('md5')\n",
    "dist/app.js": "crypto.createHash('md5')\n",
  });
  expect(result?.items).toEqual([]);
});

test("flags the md5 and sha1 packages", async () => {
  const { result } = await run({ "a.js": "var md5 = require('md5')\n", "b.ts": "import sha1 from 'sha1'\nimport { md5 } from 'js-md5'\n" });
  expect(result?.items.map((f) => [f.path, f.range?.start.line])).toEqual([["a.js", 1], ["b.ts", 1], ["b.ts", 2]]);
});

test("skips a file it cannot parse and still checks the others", async () => {
  const { result, error } = await run({
    "lib/broken.ts": "const r = /unterminated\n",
    "lib/a.ts": "crypto.createHash('md5')\n",
  });
  expect(error).toBeUndefined();
  expect(result?.items.map((f) => f.path)).toEqual(["lib/a.ts"]);
});

test("skips bundled libraries under assets", async () => {
  const { result } = await run({ "frontend/src/assets/private/three.js": "crypto.createHash('md5')\n" });
  expect(result?.items).toEqual([]);
});
