import { create, find } from "@pbuilder/sdk/commons";

export type Config = { level: number; include: string[]; exclude: string[]; output: string };

const DEFAULTS: Config = { level: 1, include: [], exclude: [], output: "reports/asvs" };

const globs = (value: unknown, key: string, path: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((g) => typeof g !== "string" || g === "")) {
    throw new Error(`${path}: "${key}" must be a list of globs`);
  }
  return value;
};

// The project's asvs.config.json, or the defaults when it does not exist. `include` and `exclude`
// add one glob each to the file's lists, so a run can narrow the scope without editing the file.
export const readConfig = async (path: string, extra: { include: string; exclude: string }): Promise<Config> => {
  const text = await find(path).read();
  let file: Record<string, unknown> = {};
  if (text !== undefined) {
    try {
      file = JSON.parse(text);
    } catch (error) {
      throw new Error(`${path} is not valid JSON: ${(error as Error).message}`);
    }
  }
  const level = file.level ?? DEFAULTS.level;
  if (level !== 1 && level !== 2 && level !== 3) throw new Error(`${path}: "level" must be 1, 2 or 3`);
  const output = file.output ?? DEFAULTS.output;
  if (typeof output !== "string" || output === "") throw new Error(`${path}: "output" must be a directory path`);
  return {
    level,
    include: [...globs(file.include, "include", path), ...(extra.include ? [extra.include] : [])],
    exclude: [...globs(file.exclude, "exclude", path), ...(extra.exclude ? [extra.exclude] : [])],
    output: output.replace(/\/+$/, ""),
  };
};

// A glob as a regular expression over a project path: `*` matches within one folder, `**`
// across folders and `?` one character.
export const globRegExp = (glob: string) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*\/|\*\*|\*|\?/g, (t) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" })[t]!)}$`,
  );

// create() renders its template with {= =} delimiters, so a literal "{=" in the content is
// written through a template action that prints it.
const literal = (content: string) => content.replaceAll("{=", '{= "{=" =}');

export const write = (path: string, content: string) => {
  create(path, { template: literal(content), options: {}, conflict: "overwrite" });
};
