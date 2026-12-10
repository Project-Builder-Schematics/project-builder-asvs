import { DialectParseError, glob } from "@pbuilder/sdk/commons";
import * as react from "@pbuilder/sdk/react";
import * as ts from "@pbuilder/sdk/typescript";
import type { Node, SourceFile } from "ts-morph";
import { globRegExp, readConfig } from "./config.ts";

// Third-party, generated and bundled code (front-end `assets/` folders hold bundled
// libraries): findings there are not the project's to fix.
export const IGNORED = ["**/node_modules/**", "**/*.min.js", "**/vendor/**", "**/dist/**", "**/build/**", "**/coverage/**", "**/assets/**"];
export const { SyntaxKind, Node: NodeKind } = ts.astLibrary;

export type Finding = {
  rule: string;
  message: string;
  severity: "error" | "warning";
  path?: string;
  range?: { start: { line: number; column: number } };
};

type Verdict = Pick<Finding, "severity" | "message"> | undefined;

export type Source = { path: string; content: string };

// The scope of the project's asvs.config.json, so that `builder validate` reads the files the
// report does. The report's evidence run also passes that scope to the engine; applying it
// again here changes nothing.
const scope = async () => {
  const config = await readConfig("asvs.config.json", { include: "", exclude: "" });
  const include = config.include.map(globRegExp);
  return {
    ignore: [...IGNORED, ...config.exclude],
    keep: <T extends { path: string }>(files: T[]) => (include.length ? files.filter((f) => include.some((re) => re.test(f.path))) : files),
  };
};

export const sources = async (pattern: string): Promise<Source[]> => {
  const { ignore, keep } = await scope();
  const files: Source[] = [];
  for (const file of keep(await glob(pattern, { ignore }))) {
    const content = await file.read();
    if (content !== undefined) files.push({ path: file.path, content });
  }
  return files;
};

export const at = (rule: string, path: string, verdict: NonNullable<Verdict>, line: number, column: number): Finding => ({
  rule,
  ...verdict,
  path,
  range: { start: { line, column } },
});

type Code = Awaited<ReturnType<typeof ts.glob>>[number] | Awaited<ReturnType<typeof react.glob>>[number];

// Every source file in scope, ordered by path: the TypeScript dialect opens .ts and .js files, the
// React dialect .tsx and .jsx.
export const code = async (): Promise<Code[]> => {
  const { ignore, keep } = await scope();
  return keep([
    ...await ts.glob("**/*.{ts,mts,cts,js,mjs,cjs}", { ignore }),
    ...await react.glob("**/*.{tsx,jsx}", { ignore }),
  ]).sort((a, b) => (a.path < b.path ? -1 : 1));
};

// The dialects refuse a file with a syntax error; it is skipped and the others are still read.
const parsed = async <T>(read: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await read();
  } catch (error) {
    if (error instanceof DialectParseError) return undefined;
    throw error;
  }
};

type Placed = { line: number; column: number } & NonNullable<Verdict>;

// Turns what `report` finds in each source file with the dialect queries into findings of
// `rule`, in the order they appear in the file.
export const query = async (
  rule: string,
  report: (file: Code) => Promise<Placed[]>,
): Promise<Finding[]> => {
  const items: Finding[] = [];
  for (const file of await code()) {
    const found = (await parsed(() => report(file))) ?? [];
    found.sort((a, b) => a.line - b.line || a.column - b.column);
    items.push(...found.map(({ line, column, ...verdict }) => at(rule, file.path, verdict, line, column)));
  }
  return items;
};

// Walks every node of every source file and turns each node `check` returns a verdict for
// into a finding of `rule`, for checks the dialect queries cannot express. Comments and
// string contents are never nodes, so they never match.
export const scan = async (rule: string, check: (node: Node, file: SourceFile) => Verdict): Promise<Finding[]> => {
  const items: Finding[] = [];
  for (const file of await code()) {
    await parsed(() => file.inspect((ast) => {
      ast.forEachDescendant((node) => {
        const verdict = check(node, ast);
        if (verdict === undefined) return;
        const { line, column } = ast.getLineAndColumnAtPos(node.getStart());
        items.push(at(rule, file.path, verdict, line, column));
      });
    }));
  }
  return items;
};

// The callee of a call or `new` expression as written, e.g. "jwt.verify" or "Function".
export const callee = (node: Node): string | undefined =>
  NodeKind.isCallExpression(node) || NodeKind.isNewExpression(node) ? node.getExpression().getText() : undefined;

export const args = (node: Node): Node[] =>
  NodeKind.isCallExpression(node) || NodeKind.isNewExpression(node) ? node.getArguments() : [];

const ASSIGNMENT = (kind: number) => kind >= SyntaxKind.FirstAssignment && kind <= SyntaxKind.LastAssignment;
// The symbol each assignment in a file writes, collected once per file: checking every
// declaration against every assignment costs declarations × assignments, which takes
// seconds on a large bundled file.
const assignedCache = new WeakMap<object, Set<unknown>>();
const assigned = (file: SourceFile): Set<unknown> => {
  let symbols = assignedCache.get(file.compilerNode);
  if (symbols === undefined) {
    symbols = new Set(file.getDescendantsOfKind(SyntaxKind.BinaryExpression).flatMap((b) => {
      const left = b.getLeft();
      return ASSIGNMENT(b.getOperatorToken().getKind()) && NodeKind.isIdentifier(left) ? [left.getSymbol()] : [];
    }));
    assignedCache.set(file.compilerNode, symbols);
  }
  return symbols;
};

// Whether any assignment in the file writes the variable after its declaration.
const reassigned = (declaration: Node): boolean => assigned(declaration.getSourceFile()).has(declaration.getSymbol());

// Casts and parentheses resolve to what they wrap. An identifier declared
// `const x = <initializer>` in the same file, or `var`/`let` with an initializer and no
// later assignment, resolves to its initializer; anything else resolves to itself.
export const resolve = (node: Node): Node => {
  if (
    NodeKind.isParenthesizedExpression(node) || NodeKind.isAsExpression(node) || NodeKind.isTypeAssertion(node) ||
    NodeKind.isSatisfiesExpression(node) || NodeKind.isNonNullExpression(node)
  ) return resolve(node.getExpression());
  if (!NodeKind.isIdentifier(node)) return node;
  for (const declaration of node.getSymbol()?.getDeclarations() ?? []) {
    if (!NodeKind.isVariableDeclaration(declaration)) continue;
    const list = declaration.getVariableStatement();
    const initializer = declaration.getInitializer();
    if (initializer === undefined || list === undefined) continue;
    if (list.getDeclarationKind() === "const" || !reassigned(declaration)) return resolve(initializer);
  }
  return node;
};

// A value no request can influence: a string or number literal, a template or `+` built
// only from such values, a property of a const object literal, or a list that maps every
// element to such a value and joins them, directly or through a const. `seen` holds the consts being expanded, so a self-referencing one stops.
const fixed = (node: Node, seen: Set<Node>): boolean => {
  const value = resolve(node);
  if (seen.has(value)) return false;
  seen.add(value);
  const result = fixedValue(value, seen);
  seen.delete(value);
  return result;
};

const fixedValue = (value: Node, seen: Set<Node>): boolean => {
  if (NodeKind.isStringLiteral(value) || NodeKind.isNoSubstitutionTemplateLiteral(value) || NodeKind.isNumericLiteral(value)) {
    return true;
  }
  if (NodeKind.isTemplateExpression(value)) {
    return value.getTemplateSpans().every((span) => fixed(span.getExpression(), seen));
  }
  if (NodeKind.isBinaryExpression(value) && value.getOperatorToken().getKind() === SyntaxKind.PlusToken) {
    return fixed(value.getLeft(), seen) && fixed(value.getRight(), seen);
  }
  if (NodeKind.isPropertyAccessExpression(value)) {
    const initializer = property(value.getExpression(), value.getName());
    return initializer !== undefined && fixed(initializer, seen);
  }
  return placeholders(value, seen);
};

// `list.map(() => "?").join(", ")`: only the length of `list` reaches the text, because every
// element becomes the same constant, as in a list of bound-parameter placeholders.
const placeholders = (value: Node, seen: Set<Node>): boolean => {
  if (!NodeKind.isCallExpression(value)) return false;
  const join = value.getExpression();
  if (!NodeKind.isPropertyAccessExpression(join) || join.getName() !== "join") return false;
  const [separator] = value.getArguments();
  if (separator !== undefined && !fixed(separator, seen)) return false;
  const map = join.getExpression();
  if (!NodeKind.isCallExpression(map)) return false;
  const target = map.getExpression();
  const [mapper] = map.getArguments();
  if (!NodeKind.isPropertyAccessExpression(target) || target.getName() !== "map" || mapper === undefined) return false;
  if (!NodeKind.isArrowFunction(mapper) && !NodeKind.isFunctionExpression(mapper)) return false;
  const body = mapper.getBody();
  if (!NodeKind.isBlock(body)) return fixed(body, seen);
  const [statement, ...rest] = body.getStatements();
  if (rest.length > 0 || !NodeKind.isReturnStatement(statement)) return false;
  const returned = statement.getExpression();
  return returned !== undefined && fixed(returned, seen);
};

export const isFixedString = (node: Node): boolean => fixed(node, new Set());

// The initializer of property `name` of an object literal, directly or through a const;
// `undefined` when the object or the property cannot be seen statically.
export const property = (node: Node | undefined, name: string): Node | undefined => {
  if (node === undefined) return undefined;
  const object = resolve(node);
  if (!NodeKind.isObjectLiteralExpression(object)) return undefined;
  const prop = object.getProperty(name);
  return NodeKind.isPropertyAssignment(prop) ? prop.getInitializer() : prop;
};

export const isObjectLiteral = (node: Node | undefined): boolean =>
  node !== undefined && NodeKind.isObjectLiteralExpression(resolve(node));

export const hasSpread = (node: Node | undefined): boolean => {
  const object = node === undefined ? undefined : resolve(node);
  return object !== undefined && NodeKind.isObjectLiteralExpression(object) &&
    object.getProperties().some((p) => NodeKind.isSpreadAssignment(p));
};

// The module an import or `require("<name>")` call loads, for those two nodes only.
export const moduleOf = (node: Node): string | undefined => {
  if (NodeKind.isImportDeclaration(node)) return node.getModuleSpecifierValue();
  const [name] = args(node);
  return callee(node) === "require" && name !== undefined && NodeKind.isStringLiteral(name) ? name.getLiteralValue() : undefined;
};

// The module a value was loaded from: `require("x")` directly or through a variable,
// or a binding of `import ... from "x"`.
export const origin = (node: Node): string | undefined => {
  const value = resolve(node);
  if (NodeKind.isIdentifier(value)) {
    for (const declaration of value.getSymbol()?.getDeclarations() ?? []) {
      const imported = declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
      if (imported !== undefined) return imported.getModuleSpecifierValue();
    }
  }
  return moduleOf(value);
};
