import { describe, expect, test } from "bun:test";
import { validateRelease } from "./validate-release.ts";

const pkg = {
  name: "@pbuilder/asvs",
  private: false,
  version: "0.1.0",
  repository: { url: "git+https://github.com/Project-Builder-Schematics/project-builder-asvs.git" },
};
const changelog = "# Changelog\n\n## 0.1.0\n";
// A registry that answers each URL with the given status and JSON body, and 500 for any other URL.
const registry = (answers: Record<string, [number, unknown]>) =>
  (async (url: string) => {
    const [status, body] = answers[url] ?? [500, "unexpected"];
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
const version = "https://registry.npmjs.org/@pbuilder%2fasvs/0.1.0";
const packument = "https://registry.npmjs.org/@pbuilder%2fasvs";

describe("validateRelease", () => {
  test("the first release of a package the registry does not have yet is allowed", async () => {
    const lookup = registry({ [version]: [404, "Not Found"], [packument]: [404, { error: "Not found" }] });
    expect(await validateRelease(pkg, changelog, {}, lookup)).toBe("0.1.0");
  });

  test("a new version of a published package is allowed", async () => {
    const lookup = registry({ [version]: [404, "version not found: 0.1.0"] });
    expect(await validateRelease(pkg, changelog, {}, lookup)).toBe("0.1.0");
  });

  test("a version the registry already has is refused", async () => {
    const lookup = registry({ [version]: [200, { version: "0.1.0" }] });
    expect(validateRelease(pkg, changelog, {}, lookup)).rejects.toThrow("registry version exists or absence is unconfirmed");
  });

  test("a version 404 while the package exists is refused", async () => {
    const lookup = registry({ [version]: [404, "Not Found"], [packument]: [200, { name: "@pbuilder/asvs" }] });
    expect(validateRelease(pkg, changelog, {}, lookup)).rejects.toThrow("registry version exists or absence is unconfirmed");
  });
});
