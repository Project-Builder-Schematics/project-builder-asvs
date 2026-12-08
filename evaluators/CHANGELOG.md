# Changelog

## 0.2.0

- Requires `@pbuilder/sdk` 0.31.1 or later within 0.31, as a peer dependency.
- The evaluators read source files through the SDK's TypeScript and React dialects. They now also read `.mts` and `.cts` files.
- V11.4.1 and the code part of V3.2.2 use the dialect queries (`calls`, `assignments`, `getImports`, `jsxAttributes`). The other checks walk the syntax tree through the dialect's `inspect`, which follows a value held in a variable where the queries do not.
- A source file with a syntax error is skipped. The other files are still checked.
- Files under an `assets/` folder are skipped, like `vendor/` and `dist/`, because front-end projects keep bundled libraries there.

## 0.1.0

- Nine evaluation schematics for OWASP ASVS 5.0 Level 1, for JavaScript and TypeScript: V1.2.4 SQL built from non-constant values, V1.3.2 dynamic code execution, V1.5.1 XML external entities, V3.2.2 unsafe HTML sinks, V3.3.1 cookies without Secure, V3.4.2 CORS allowing any origin, V9.1.2 JWT algorithm allowlist, V11.4.1 weak hash functions, V14.2.1 secrets in query strings.
- The published `package.json` carries the coverage table in its `asvs` field.
