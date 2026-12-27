/**
 * Root Oxlint config: Oxlint's own rules, and through `jsPlugins` the Interlace ESLint plugins
 * (D-20261226-oxlint-replaces-eslint). It dogfoods the Interlace ecosystem at maximum strength.
 *
 * Policy: EVERY rule of every installed Interlace plugin is on at `error`,
 * computed from the plugin's own rule table, so a new rule in a plugin release
 * is on here the day it lands. Only three kinds of exception exist, each named
 * in OFF with its reason: a conflicting pair (one side wins), a rule that
 * cannot apply to this codebase, or a documented false positive tracked in the
 * eslint monorepo. `--deny-warnings` in CI; nothing is at `warn`.
 */
import anthropicSecurity from "eslint-plugin-anthropic-security";
import browserSecurity from "eslint-plugin-browser-security";
import conventions from "eslint-plugin-conventions";
import drizzleSecurity from "eslint-plugin-drizzle-security";
import expressSecurity from "eslint-plugin-express-security";
import geminiSecurity from "eslint-plugin-gemini-security";
import importNext from "eslint-plugin-import-next";
import jwtSecurity from "eslint-plugin-jwt-security";
import knexSecurity from "eslint-plugin-knex-security";
import lambdaSecurity from "eslint-plugin-lambda-security";
import maintainability from "eslint-plugin-maintainability";
import mcpSdkSecurity from "eslint-plugin-mcp-sdk-security";
import modernization from "eslint-plugin-modernization";
import modularity from "eslint-plugin-modularity";
import mongodbSecurity from "eslint-plugin-mongodb-security";
import mysqlSecurity from "eslint-plugin-mysql-security";
import nestjsSecurity from "eslint-plugin-nestjs-security";
import nodeSecurity from "eslint-plugin-node-security";
import openaiSecurity from "eslint-plugin-openai-security";
import operability from "eslint-plugin-operability";
import postgresqlSecurity from "eslint-plugin-postgresql-security";
import prismaSecurity from "eslint-plugin-prisma-security";
import reactA11y from "eslint-plugin-react-a11y";
import reactFeatures from "eslint-plugin-react-features";
import reliability from "eslint-plugin-reliability";
import secureCoding from "eslint-plugin-secure-coding";
import sequelizeSecurity from "eslint-plugin-sequelize-security";
import sqliteSecurity from "eslint-plugin-sqlite-security";
import supabaseSecurity from "eslint-plugin-supabase-security";
import typeormSecurity from "eslint-plugin-typeorm-security";
import vercelAiSecurity from "eslint-plugin-vercel-ai-security";
import { configs as truepass } from "truepass/eslint";

// Library-surface plugins. burgee imports none of these libraries, so each one
// should stay silent here — a finding from one is a false positive to fix in the
// eslint monorepo, which is why they are on rather than skipped.
type Rules = Record<string, unknown>;
type Table = { rules?: Record<string, { meta?: { deprecated?: unknown } }> };
type Plugin = Table & { default?: Table };
type Exceptions = { off?: Record<string, string>; options?: Record<string, unknown> };

const SURFACE = {
  "anthropic-security": anthropicSecurity,
  "drizzle-security": drizzleSecurity,
  "express-security": expressSecurity,
  "gemini-security": geminiSecurity,
  "jwt-security": jwtSecurity,
  "knex-security": knexSecurity,
  "lambda-security": lambdaSecurity,
  "mcp-sdk-security": mcpSdkSecurity,
  "mongodb-security": mongodbSecurity,
  "mysql-security": mysqlSecurity,
  "nestjs-security": nestjsSecurity,
  "openai-security": openaiSecurity,
  "postgresql-security": postgresqlSecurity,
  "prisma-security": prismaSecurity,
  "sequelize-security": sequelizeSecurity,
  "sqlite-security": sqliteSecurity,
  "supabase-security": supabaseSecurity,
  "typeorm-security": typeormSecurity,
  "vercel-ai-security": vercelAiSecurity,
};

const TSX_FILES = ["apps/**/*.tsx"];
/** Everything that ships to a browser: the docs app's components and routes. */
const BROWSER_FILES = ["apps/**/*.{ts,tsx}"];

/**
 * Every non-deprecated rule of `plugin`, under `ns`, at `error` unless OFF
 * or OPTIONS says otherwise. Keys containing "/" are the doubled-namespace
 * aliases some plugins still export (`maintainability/cognitive-complexity`
 * next to `cognitive-complexity`) — skipped, the bare key is the rule.
 */
function everyRule(ns: string, plugin: Plugin, { off = {}, options = {} }: Exceptions = {}): Rules {
  const table = (plugin.default ?? plugin).rules ?? {};
  const configured = new Map(Object.entries(options));
  const live = Object.entries(table).filter(([name, rule]) => !name.includes("/") && !rule.meta?.deprecated);
  return Object.fromEntries(
    live.map(([name]) => {
      if (name in off) return [`${ns}/${name}`, "off"];
      return [`${ns}/${name}`, configured.has(name) ? ["error", configured.get(name)] : "error"];
    }),
  );
}

// ── Exceptions, each with its reason ────────────────────────────────────────
const OFF: Record<string, Record<string, string>> = {
  "import-next": {
    // Conflicting pairs: this repo uses named exports; default exports only where
    // a framework demands them (Next.js route files, config files — see below).
    "prefer-default-export":
      "conflicts with no-default-export; named exports win",
    "no-named-export": "conflicts with the named-export policy",
    order: "duplicate of enforce-import-order",
    // New in import-next 4 (on by default): fights the code as written.
    "consistent-type-specifier-style": "repo style is inline `import { type X }` (991 vs 49 top-level)",
    "no-nodejs-modules":
      "this is a Node CLI toolkit; node builtins are the point",
    "no-internal-modules":
      "fumadocs and next are consumed via documented subpaths",
    "dynamic-import-chunkname": "webpack-only annotation; Turbopack ignores it",
    // Resolver noise until a TS-aware import resolver is wired (same as interlace).
    "no-unresolved":
      "default resolver cannot map ESM .js specifiers to .ts sources",
  },
  "secure-coding": {},
  "node-security": {},
  conventions: {},
  maintainability: {},
  modernization: {},
  modularity: {},
  operability: {},
  reliability: {},
  "react-a11y": {},
  "react-features": {
    // Every app compiles JSX with the automatic runtime (Next.js), so no file needs a
    // `React` binding; this rule is for the classic runtime. 2.0 reports one error per
    // JSX file here (189) and offers no project-level runtime switch: ofri-peretz/eslint#1550.
    "react-in-jsx-scope": "classic-runtime rule; every app uses the automatic runtime",
  },
  "browser-security": {},
  "lambda-security": {},
};

const OPTIONS: Record<string, Record<string, unknown>> = {
  "import-next": {
    // Side-effect imports are how Next loads global CSS.
    "no-unassigned-import": { allowModules: ["./global.css"] },
    // NodeNext packages must write `./index.js`; TS/TSX source imports never carry one.
    extensions: {
      default: "never",
      pattern: { js: "always", mjs: "always", json: "always", css: "always" },
    },
  },
  conventions: {
    // Tool config files are named by their tools (next.config.mjs, vitest.config.ts).
    "filename-case": { case: "kebabCase" },
    // Pinned to the default this rule shipped until eslint-plugin-conventions 6.0.0, which
    // flipped it from `in` to `Object.hasOwn`. That is the whole behaviour change between
    // 5.3.5 and 6.0.2 — the rule body is otherwise identical — and it is the wrong default
    // for TypeScript: `in` is the narrowing operator and `Object.hasOwn` is not. Measured
    // against a union `A | B` where only `A` carries `reason`, reading that field behind a
    // `hasOwn` guard fails to compile with "Property 'reason' does not exist on type
    // 'A | B'", and reading it behind an `in` guard compiles. Unpinned the rule fires 48
    // times here, every one of them at a discriminated union.
    //
    // It does not autofix across that boundary — the rule refuses a fix when the two forms
    // disagree about the prototype chain — so nothing was silently rewritten. Pinning keeps
    // the consistency check working rather than turning it off, and the five places that
    // deliberately use `Object.hasOwn` keep their own disables and their reasons.
    "consistent-existence-index-check": { preferred: "in" },
  },
};

/** Off for ports graded by the incumbent's own suite: they keep the incumbent's shape. */
const PORTED: Rules = {
  "maintainability/consistent-function-scoping": "off",
  "maintainability/cognitive-complexity": "off",
  "maintainability/identical-functions": "off",
  "maintainability/nested-complexity-hotspots": "off",
  "maintainability/max-parameters": "off",
  "maintainability/no-missing-error-context": "off",
  "reliability/no-missing-error-context": "off",
  "maintainability/no-unhandled-promise": "off",
  "reliability/no-unhandled-promise": "off",
  "reliability/no-unsafe-type-narrowing": "off",
  "secure-coding/detect-object-injection": "off",
  "secure-coding/no-improper-type-validation": "off",
  "conventions/no-magic-numbers": "off",
  "operability/no-process-exit": "off",
  "modernization/prefer-event-target": "off",
  "import-next/exports-last": "off",
  "import-next/consistent-type-specifier-style": "off",
  "import-next/no-barrel-file": "off",
  // The yargs port adds: its module shape (yargs' own `if/else if` chains, nested
  // ternaries, empty catches that yargs documents as deliberate, a logger whose whole job
  // is console.log/console.error, yargs-parser's flag regexes, cliui's RegExp built from
  // a constant pattern, `new YError(msg)` where the message is the caller's).
  "maintainability/no-lonely-if": "off",
  "maintainability/no-nested-ternary": "off",
  "maintainability/no-silent-errors": "off",
  "reliability/no-silent-errors": "off",
  "operability/no-console-log": "off",
  "operability/no-debug-code-in-production": "off",
  "secure-coding/no-redos-vulnerable-regex": "off",
  "secure-coding/detect-non-literal-regexp": "off",
  "maintainability/error-message": "off",
  "reliability/error-message": "off",
  // FP 17 — see the list above.
  "conventions/consistent-existence-index-check": "off",
};

export default {
  // Each plugin by the prefix its rules carry. `local` is ours: truepass's rules and the fast-check one.
  jsPlugins: [
    { name: "anthropic-security", specifier: "eslint-plugin-anthropic-security" },
    { name: "browser-security", specifier: "eslint-plugin-browser-security" },
    { name: "conventions", specifier: "eslint-plugin-conventions" },
    { name: "drizzle-security", specifier: "eslint-plugin-drizzle-security" },
    { name: "express-security", specifier: "eslint-plugin-express-security" },
    { name: "gemini-security", specifier: "eslint-plugin-gemini-security" },
    { name: "import-next", specifier: "eslint-plugin-import-next" },
    { name: "jwt-security", specifier: "eslint-plugin-jwt-security" },
    { name: "knex-security", specifier: "eslint-plugin-knex-security" },
    { name: "lambda-security", specifier: "eslint-plugin-lambda-security" },
    { name: "maintainability", specifier: "eslint-plugin-maintainability" },
    { name: "mcp-sdk-security", specifier: "eslint-plugin-mcp-sdk-security" },
    { name: "modernization", specifier: "eslint-plugin-modernization" },
    { name: "modularity", specifier: "eslint-plugin-modularity" },
    { name: "mongodb-security", specifier: "eslint-plugin-mongodb-security" },
    { name: "mysql-security", specifier: "eslint-plugin-mysql-security" },
    { name: "nestjs-security", specifier: "eslint-plugin-nestjs-security" },
    { name: "node-security", specifier: "eslint-plugin-node-security" },
    { name: "openai-security", specifier: "eslint-plugin-openai-security" },
    { name: "operability", specifier: "eslint-plugin-operability" },
    { name: "postgresql-security", specifier: "eslint-plugin-postgresql-security" },
    { name: "prisma-security", specifier: "eslint-plugin-prisma-security" },
    { name: "react-a11y", specifier: "eslint-plugin-react-a11y" },
    { name: "react-features", specifier: "eslint-plugin-react-features" },
    { name: "reliability", specifier: "eslint-plugin-reliability" },
    { name: "secure-coding", specifier: "eslint-plugin-secure-coding" },
    { name: "sequelize-security", specifier: "eslint-plugin-sequelize-security" },
    { name: "sqlite-security", specifier: "eslint-plugin-sqlite-security" },
    { name: "supabase-security", specifier: "eslint-plugin-supabase-security" },
    { name: "typeorm-security", specifier: "eslint-plugin-typeorm-security" },
    { name: "vercel-ai-security", specifier: "eslint-plugin-vercel-ai-security" },
    { name: "truepass", specifier: "./scripts/oxlint-plugin.mjs" },
  ],
  settings: {
    // Oxlint hands a plugin no parser, and import-next reads what an imported file exports with one:
    // without this it finds nothing and says nothing. JavaScript only, which is what it read under
    // ESLint; over TypeScript it calls `export *` beside a local override a duplicate export.
    "import/parsers": { "@typescript-eslint/parser": [".js", ".mjs", ".cjs"] },
  },
  ignorePatterns: [
    // Agent worktrees are whole copies of this repo. Linting them lints every
    // file twice and fails on whatever a stale copy still contains.
    ".claude/**",
    // hookset's Claude hook pack: standalone hook programs vendored byte-identical into each
    // repo's `.claude/hooks/` (ignored above), where a process exit IS the protocol. Their
    // deny/allow cases run as `--self-test` from `packages/hookset/src/claude.test.ts`.
    "packages/hookset/claude/**",
    // oxmutate's sandbox: a copy of the project while the command runner or the type checker
    // runs, removed after it. Linting it lints the project twice, mid-copy.
    "**/.oxmutate-tmp/**",
    "**/dist/**",
    "**/.next/**",
    "**/.source/**",
    "**/.turbo/**",
    // `vercel pull`/`vercel build` write here, at the REPO ROOT now that the Vercel
    // project deploys from the root. It is Vercel's generated Build Output API tree
    // (bundled launchers, vendored CommonJS), it is gitignored, and linting it buries
    // real findings under hundreds of errors from code nobody here wrote.
    "**/.vercel/**",
    "**/node_modules/**",
    "**/coverage/**",
    "**/.dev-fixtures/**",
    // B4's generated entry-point fixtures and their esbuild output. `benchmarks/.gitignore`
    // already excludes them from git, but a flat config does not read a nested `.gitignore`,
    // so without this line `npm run bench` followed by `npm run lint` fails on a file the
    // benchmark wrote. Both commands are in CONTRIBUTING; the order between them was not.
    "benchmarks/.fixtures/**",
    ".sdlc/research/issues/**",
    // oxmutate M0 spike and Vitest probe: the exact harnesses that produced the numbers in
    // .sdlc/intents/oxmutate/m0-results.md, kept as evidence and re-runnable through
    // m0/reproduce.sh. Linting it to the product rules would change the code the
    // measurement ran; the product package (M1) is linted like every other.
    ".sdlc/intents/oxmutate/m0/**",
    // native-engine M0, for the same reason: the harness and fixture behind the numbers in
    // .sdlc/intents/native-engine/spec.md, re-runnable through m0/reproduce.sh. The fixture is
    // a migrate input (bare `vi`, `jest`, `require`) on purpose, so no rule set fits it.
    ".sdlc/intents/native-engine/m0/**",
    // oxmutate SC8 head-to-head harness, for the same reason: the exact scripts behind the runs
    // in .sdlc/intents/oxmutate/sc8/RUNS.md. The ledger generator, scripts/sc8-ledger.mjs, is linted.
    ".sdlc/intents/oxmutate/sc8/harness/**",
    "apps/*/next-env.d.ts",
    // Vendored upstream test suites (compat-oracle C6). They are the hosts' own
    // files, unmodified except one import specifier, and are graded, never linted:
    // "fixing" them would grade our reading of the host instead of the host.
    "packages/*/vendor/**",
  ],

  rules: {
    // Terminal packages match ANSI and C0 escapes on purpose.
    "no-control-regex": "off",
    // contractdiff lints Spectral and Redocly rulesets, whose rules have a `then:` key.
    "unicorn/no-thenable": "off",
    // Ports graded by the incumbent's own suite keep the incumbent's shape (commander, yargs, chalk).
    "no-this-alias": "off",
    "unicorn/no-new-array": "off",
    "typescript/no-unsafe-declaration-merging": "off",
    // Vitest reads a hook's fixtures from a destructured first parameter, which is often empty.
    "no-empty-pattern": "off",
    // 47 dead imports and locals across ~15 packages, and three style rules; removing them touches
    // published sources, so it lands as its own change. Turn these back on when it does.
    "no-unused-vars": "off",
    "unicorn/no-useless-spread": "off",
    "unicorn/prefer-string-starts-ends-with": "off",
    "unicorn/no-useless-fallback-in-spread": "off",

    // ── Every Interlace rule, everywhere ──
    ...everyRule("secure-coding", secureCoding, {
      off: OFF["secure-coding"],
    }),
    ...everyRule("node-security", nodeSecurity, {
      off: OFF["node-security"],
    }),
    ...everyRule("conventions", conventions, {
      off: OFF.conventions,
      options: OPTIONS.conventions,
    }),
    ...everyRule("import-next", importNext, {
      off: OFF["import-next"],
      options: OPTIONS["import-next"],
    }),
    ...everyRule("maintainability", maintainability, {
      off: OFF.maintainability,
    }),
    ...everyRule("modernization", modernization, { off: OFF.modernization }),
    ...everyRule("modularity", modularity, { off: OFF.modularity }),
    ...everyRule("operability", operability, { off: OFF.operability }),
    ...everyRule("reliability", reliability, { off: OFF.reliability }),
    ...Object.assign(
      {},
      ...Object.entries(SURFACE).map(([ns, plugin]) =>
        everyRule(ns, plugin, { off: OFF[ns] }),
      ),
    ),
  },
  overrides: [
  {
    // Tests build sparse arrays, setters and optional chains to exercise exactly those edges.
    files: ["**/*.test.ts", "**/*.test.mts", "**/*.test.tsx", "**/*.test.js", "**/*.test.mjs"],
    rules: { "no-sparse-arrays": "off", "no-setter-return": "off", "no-unsafe-optional-chaining": "off" },
  },

  // ── React, docs app only ──────────────────────────────────────────────────
  // .ts as well as .tsx: custom hooks live in plain .ts files.
  {
    files: BROWSER_FILES,
    rules: {
      ...everyRule("react-a11y", reactA11y, { off: OFF["react-a11y"] }),
      ...everyRule("react-features", reactFeatures, {
        off: OFF["react-features"],
      }),
    },
  },

  // ── The browser, docs app only ────────────────────────────────────────────
  // The engine never runs in one, so these rules have nothing to say about it;
  // the docs app is a real browser app with storage, postMessage and a canvas,
  // and that is exactly the surface this plugin grades.
  {
    files: BROWSER_FILES,
    rules: {
      ...everyRule("browser-security", browserSecurity, {
        off: OFF["browser-security"],
      }),
    },
  },

  // ── Framework-mandated default exports ────────────────────────────────────
  {
    files: [
      "apps/*/src/app/**",
      "apps/*/source.config.ts",
      // Loaded by fumadocs-mdx as an app's source.config — the default export is its contract.
      "apps/docs-chassis/src/source-config.mjs",
      "**/*.config.{js,mjs,ts,mts}",
      "oxlint.config.mts",
      "commitlint.config.mjs",
    ],
    rules: { "import-next/no-default-export": "off" },
  },

  {
    // A package's vitest config reaches the root's coverage policy. It is a *config* reading
    // a config, not source reading source, and the alternative is the same exclusion list
    // copied into four files — which is how it drifts and how a façade quietly starts being
    // counted again. The packages themselves still depend on nothing.
    files: ["packages/*/vitest.config.ts", "packages/*/compat/vitest.config.ts", "apps/*/vitest.config.ts", "examples/*/vitest.config.ts", "benchmarks/vitest.config.ts"],
    rules: {
      "import-next/no-relative-parent-imports": "off",
      "import-next/no-relative-packages": "off",
    },
  },

  // ── Scope-specific exceptions ─────────────────────────────────────────────
  {
    // closeout's `signal-exit` façade is CommonJS because the incumbent's own suite re-evaluates
    // it under a changed `process`, which an ES module cannot be (closeout spec, 2026-09-23).
    // `import x = require()` and `export =` are therefore the syntax, not a lapse, and the one
    // export object is what Node's lexer turns into named exports.
    // burgee's `yargs/v17.cts` is CommonJS for the same reason: yargs 17's suite busts the require
    // cache and requires the entry again for a singleton over a new `process.argv`
    // (`previous-majors` R4), and `export =` is what `require()` of yargs 17 returns.
    files: ["packages/closeout/src/*.cts", "packages/burgee/src/yargs/v17.cts"],
    rules: {
      "import-next/no-commonjs": "off",
      "import-next/unambiguous": "off",
      "import-next/no-unused-modules": "off",
      "import-next/no-default-export": "off",
    },
  },
  {
    // Tests import the package's public entry on purpose; scripts and tests are
    // entry points with nothing to export.
    files: ["**/*.test.ts", "**/*.test.mjs", "scripts/**"],
    rules: {
      "import-next/no-barrel-import": "off",
      "import-next/no-unused-modules": ["error", { allowImportOnly: true }],
    },
  },
  {
    // truepass, dogfooded: focused, unexplained-skip, fixed-sleep and retried tests, at error
    // like every other rule. The findings that predate it carry a disable with a reason on their
    // own line: a new finding fails, and so does a disable whose finding is gone, so the count
    // only goes down. Built from dist, so `npm run lint` builds truepass first.
    rules: truepass.recommended.rules,
    files: ["**/*.test.{ts,tsx,mts,cts,mjs,js}", "**/vitest.config.{ts,mts}", "**/vitest.*.config.{ts,mts}", "**/playwright.config.ts"],
  },
  {
    // fast-check 5 runs every property asynchronously: `fc.assert(...)` as a bare statement passes
    // whatever the property does. TypeScript accepts it, so the lint is what catches it.
    // It has no default export either, so a namespace import is the one form 4 and 5 both take.
    files: ["**/*.ts", "**/*.mts"],
    rules: {
      "import-next/no-namespace": ["error", { ignore: ["fast-check"] }],
      "truepass/no-restricted-syntax": [
        "error",
        {
          selector: "ExpressionStatement > CallExpression[callee.object.name='fc'][callee.property.name='assert']",
          message: "fc.assert returns a promise since fast-check 5: await it, or the test passes without checking the property.",
        },
      ],
    },
  },
  {
    // Scripts are process entry points; their exit code is their contract (E1). They also
    // sit one level below the repo root, so the workspace-wide configs they lock — the
    // coverage policy, the codecov components — are reached with `../`. That is the
    // dependency, stated: a script asserting about a root config has to read the root config.
    files: ["scripts/**"],
    rules: {
      "operability/no-process-exit": "off",
      "import-next/no-relative-parent-imports": "off",
    },
  },
  {
    // The lint config imports every plugin by design.
    files: ["oxlint.config.mts"],
    rules: { "import-next/max-dependencies": "off" },
  },
  {
    // Docs copy is static English; i18n is out of scope (spec.md).
    files: TSX_FILES,
    rules: { "react-features/jsx-no-literals": "off" },
  },
  {
    // next/og renders this once on the server through satori: inline styles
    // are the only styling it understands, there is no CSS, no token, no
    // re-render. The brand hex values here are the dark-theme tokens verbatim.
    files: ["apps/*/src/app/opengraph-image.tsx", "apps/docs-chassis/src/og.tsx"],
    rules: {
      "react-features/no-raw-color-literal": "off",
      "react-features/no-inline-style": "off",
      "react-features/react-render-optimization": "off",
      "react-features/no-unnecessary-rerenders": "off",
    },
  },

  // ── Documented false positives (tracked in ofri-peretz/eslint) ────────────
  // FIXED UPSTREAM and removed from this file on 2026-09-10, in the releases named:
  //   FP 1, 15  no-missing-null-checks    reliability 4.1.6 — a guard now covers the chain
  //             it starts, a ternary guards whichever arm its test proves, `&&` covers its
  //             whole right operand, and a try/catch that cannot fall through ends a branch.
  //   FP 7, 22, 23  no-insecure-comparison  secure-coding 5.3.5 — a destructured sibling no
  //             longer inherits its container's name, and a source literal is not an operand
  //             an attacker can vary.
  //   FP 11     require-data-minimization  operability — a static config literal collects
  //             nothing.
  //   FP 14     no-magic-numbers           conventions — a negative literal in its own
  //             const definition is the extraction the rule asks for.
  //   FP 16     no-unchecked-loop-condition  secure-coding 5.3.5 — `for (;;)` whose body
  //             breaks gets the exemption `while (true)` already had.
  //   FP 18     prefer-at                  modernization — the autofix no longer rewrites
  //             an assignment target into `rows.at(-1) += s`, which does not parse.
  // Each was re-measured at zero on this source before its exception was deleted.
  //
  // FP 17: consistent-existence-index-check prefers `in`, and this codebase checks own
  //   properties on user-supplied objects on purpose — the two differ on inherited keys.
  //   The rule no longer AUTOFIXES across that boundary (conventions 5.3.5), so the danger
  //   is gone; what remains is a style preference this repo does not share, and the rule
  //   stays off for the ports rather than being argued with per site.
  // FP 12 (no exception needed, the code was hoisted): consistent-function-scoping fires on
  // an arrow that is already at module scope when it is wrapped in a type assertion, and on
  // trivial callbacks written inline inside an object literal that is passed as an argument,
  // a shape unicorn's rule exempts. Seen 2026-09-07 in packages/burgee/src/help.test.ts.
  // void-dom-elements-no-children matches next/link's <Link> as the void <link>
  // element (case-insensitive tag match). Finding 5.
  {
    files: TSX_FILES,
    rules: { "react-features/void-dom-elements-no-children": "off" },
  },
  // The root `scripts/**` glob above predates per-package scripts, and this is the first
  // one: a generator spawned as a program (`node scripts/generate-width-tables.mjs`), so it
  // exports nothing and is never imported, and it reads the incumbent it grades against
  // from the root's pins rather than declaring one of its own (R7/#217).
  {
    files: ["packages/*/scripts/**"],
    rules: {
      "import-next/no-unused-modules": "off",
      "import-next/no-extraneous-dependencies": "off",
    },
  },
  // A graded incumbent is pinned once, at the root, so the whole workspace grades against
  // the same version — that is this branch's point. The differential tests that import it
  // therefore sit in a package whose own package.json deliberately does not declare it, and
  // the rule is reading the wrong manifest rather than finding a real undeclared dependency.
  {
    files: ["packages/*/src/**/*.test.ts"],
    rules: { "import-next/no-extraneous-dependencies": "off" },
  },
  // oxmutate's Stryker grade (SC9): the harness the vendored, unedited Stryker mutator specs
  // resolve to. It reaches the package's own native core in `../src` (the thing graded), prints
  // with the root-pinned `typescript` as the graded tests do, and its setup file is a Vitest
  // entry point that exports nothing.
  {
    files: ["packages/oxmutate/compat/**"],
    rules: {
      "import-next/no-relative-parent-imports": "off",
      "import-next/no-extraneous-dependencies": "off",
      "import-next/no-unused-modules": "off",
    },
  },
  // The docs apps read two files outside every workspace, by path, on purpose. The chassis's
  // config reader imports `.github/vercel-apps.json` — the one table that names every app —
  // so Next inlines it at build time; and each app's site module imports its documented
  // package's `package.json`, which no package exports (and adding an export would change a
  // published surface to serve a docs site). Both are the dependency, stated.
  {
    files: ["apps/docs-chassis/src/config.ts", "apps/*/src/site.ts", "apps/docs/src/lib/site.ts"],
    rules: {
      "import-next/no-relative-parent-imports": "off",
      "import-next/no-relative-packages": "off",
    },
  },
  // Two specifiers no package.json can declare: fumadocs' virtual module
  // `fumadocs-mdx:collections/server` and the types-only `mdx/types`.
  {
    files: ["apps/*/src/source.ts", "apps/*/src/lib/source.ts", "apps/docs-chassis/src/mdx.tsx", "apps/docs-chassis/src/source.ts"],
    rules: { "import-next/no-extraneous-dependencies": "off" },
  },
  // scripts/lint-workflows.ts (copied verbatim from ofri-peretz/eslint):
  //   - no-console-spaces reads a template literal whose interpolation sits
  //     next to a space as whitespace between console parameters. There is
  //     one parameter.
  //   - no-improper-type-validation (secure-coding 5.x) reports the typeof
  //     object check in triggers() although null and arrays have already
  //     returned on that path; its own message says a known-non-null value
  //     is not a finding. Tracked against secure-coding.
  // The xpath / resource-allocation / extraneous-dependencies overrides that
  // used to sit here were fixed upstream (ofri-peretz/eslint#894) and removed.
  {
    files: ["scripts/lint-workflows.ts"],
    rules: {
      "conventions/no-console-spaces": "off",
      "secure-coding/no-improper-type-validation": "off",
    },
  },
  // ── SDLC scripts (scripts/control-bands.ts, scripts/run-evals.ts, tests) ──
  {
    // Shared test fixtures. `codecov.yml` ignores `__fixtures__` and
    // `vitest-coverage.config.ts` excludes it, because a fixture is test code that happens
    // not to be named `.test.ts` — it is scaffolding two suites share so neither grows its
    // own drifting copy. The rules below are the same ones test files are exempt from, plus
    // the parent import a fixture in a subdirectory cannot avoid: the module it fakes lives
    // one level up, and that is the dependency, stated.
    files: ["**/__fixtures__/**"],
    rules: {
      "conventions/no-magic-numbers": "off",
      "import-next/no-relative-parent-imports": "off",
      "import-next/no-unused-modules": ["error", { allowImportOnly: true }],
    },
  },
  {
    // Test files: numbers in fixtures are the fixture.
    files: ["**/*.test.ts"],
    rules: {
      "conventions/no-magic-numbers": "off",
      // FP 9: a test that writes a package.json fixture has a `version` field that
      // must be an exact version, not a caret range. The rule reads any object
      // literal with a `version` key as a dependency map.
      "conventions/prefer-dependency-version-strategy": "off",
    },
  },
  {
    files: ["scripts/**"],
    rules: {
      // Findings 3 and 6 (see above), which the ported scripts trip in the same
      // shapes: directory-bounded loops and `${x}` next to a space in console text.
      "secure-coding/no-unlimited-resource-allocation": "off",
      "conventions/no-console-spaces": "off",
      // Maps keyed by band id from .sdlc/bands/control-bands.json, a committed file, not
      // input; the rule cannot tell the two apart.
      "secure-coding/detect-object-injection": "off",
      // Rethrowing a caught error after an ENOENT check keeps the original error.
      "maintainability/no-missing-error-context": "off",
    },
  },
  {
    // The watcher imports eslint.config.mjs to count rules; the evals runner runs
    // shell checks written in committed case files. Both are repo-owned inputs.
    files: ["scripts/control-bands.ts"],
    rules: {
      "node-security/no-dynamic-dependency-loading": "off",
      "node-security/no-dynamic-require": "off",
    },
  },
  {
    files: ["scripts/run-evals.ts"],
    rules: { "node-security/no-dynamic-command-string": "off" },
  },
  // ── The two host front-ends, now that each is a directory ─────────────────
  {
    // `commander.ts` and `yargs.ts` stay at `src/` because the `exports` map publishes
    // them from `dist/`; their internals moved into `src/commander/` and `src/yargs/`,
    // which is what makes a 43-file flat directory readable. The engine those front-ends
    // are front-ends *for* — `manifest.ts`, `execute.ts`, `exit-code.ts`, `schema.ts` —
    // stays one level up, so every file in either directory reaches `../` by construction.
    //
    // That is the dependency arrow the package is built on and the one the weight lock
    // already asserts, not an unclear one. The rule stays on everywhere else in the
    // package, including on the engine, which must never reach *down* into a front-end.
    files: [
      "packages/burgee/src/commander/**/*.ts",
      "packages/burgee/src/yargs/**/*.ts",
      // `meow/` joined them on 2026-09-21 for the same reason: `meow.ts` is published from
      // the `exports` map and its parts sit one directory down, so every one of them reaches
      // `../yargs-parser.js` and `../runtime.js` by construction.
      "packages/burgee/src/meow/**/*.ts",
      // `controlroom/ink` reads the process only through the package's one runtime seam, which
      // sits one directory up by construction (Y9): the same arrow, the same reason.
      "packages/controlroom/src/ink/*.ts",
    ],
    rules: { "import-next/no-relative-parent-imports": "off" },
  },

  // ── roundel's colour-space maths ───────────────────────────────────────────
  {
    // `toOklab` is Björn Ottosson's two 3x3 matrices, eighteen published coefficients. Naming
    // each one would mean eighteen constants whose names could only restate their position in
    // a matrix (`OKLAB_M1_ROW0_COL1`), which is less readable than the arithmetic and costs
    // real bytes in `dist/` — the first draft held them in arrays and `./theme` grew 2,766 B
    // against a budget the package's whole claim rests on.
    //
    // They are a reproduction of a specification, like boxen's border table: the test pins
    // them to five reference values computed outside this file, which is a stronger guarantee
    // than a name. `max-parameters` for `degrade`/`resolve` is the same trade — the colour,
    // the ground and the floor all have to arrive somewhere.
    files: ['packages/roundel/src/theme.ts'],
    rules: {
      "conventions/no-magic-numbers": "off",
      "maintainability/max-parameters": "off",
    },
  },

  // ── The benchmark suite (intent cli-benchmarks) ───────────────────────────
  {
    // `benchmarks/run.ts` and the axes are process entry points with nothing to export
    // to the rest of the tree, and the design's layout (spec.md) puts each axis in
    // `axes/` beside the modules it shares with the others — `record.ts`, `stats.ts`,
    // `bands.ts` — so every axis reaches one directory up by construction.
    files: ["benchmarks/**"],
    rules: {
      "import-next/no-relative-parent-imports": "off",
      "import-next/no-barrel-import": "off",
      "import-next/no-unused-modules": ["error", { allowImportOnly: true }],
    },
  },
  {
    // A B1 task's `check` is a shell one-liner in a committed `tasks/*.json`, run to
    // decide whether the agent did what was asked. It is repo-owned input, the same
    // shape `scripts/run-evals.ts` runs its case checks in, and there is no way to
    // express "whatever this task says success means" as an argument array.
    files: ["benchmarks/axes/agent.ts", "benchmarks/tasks.test.ts"],
    rules: { "node-security/no-dynamic-command-string": "off" },
  },
  {
    // apicontract's eval checks import the module the agent just wrote, by path, to call it
    // with a fake fetch: loading that file is the check. They are entry scripts run by a case's
    // `shell` line, so they export nothing.
    files: ["evals/fixtures/apicontract/check-*.mjs"],
    rules: {
      "node-security/no-unsafe-dynamic-require": "off",
      "node-security/no-dynamic-dependency-loading": "off",
      "import-next/no-unused-modules": "off",
    },
  },
  {
    // provedone's, replz's and hookset's eval checks are entry scripts run by their case's `shell` line, so
    // they export nothing.
    files: ["evals/fixtures/provedone/check-*.mjs", "evals/fixtures/replz/check-*.mjs", "evals/fixtures/hookset/check-*.mjs"],
    rules: { "import-next/no-unused-modules": "off" },
  },
  {
    // The published numbers *are* the content of this file: 52 KB, 1,360 commander
    // cases, 804 yargs. Naming each one a constant would put the number one line
    // further from the claim it settles, which is the opposite of the point.
    files: ["benchmarks/claims.ts"],
    rules: { "conventions/no-magic-numbers": "off" },
  },
  {
    // B5's workloads (D-20260929-b5-runtime-ratchets). Each is data in the shape of a program:
    // the iteration counts, column widths and terminal sizes *are* the workload, and naming each
    // one a constant would put the number a line further from the job it describes. The harness
    // loads a workload by path and reads its default export, the one shape every file shares.
    // `runtime-test/` holds workloads only `runtime.test.ts` runs, in the same shape.
    files: ["benchmarks/fixtures/runtime/**", "benchmarks/fixtures/runtime-test/**"],
    rules: {
      "conventions/no-magic-numbers": "off",
      "import-next/no-default-export": "off",
      "import-next/no-unused-modules": "off",
      // Workloads import each upstream the way its README does (`import slice from 'slice-ansi'`).
      "import-next/no-named-as-default": "off",
    },
  },
  {
    // The harness times one side and then the other: sequential awaits *are* the measurement,
    // and running them concurrently would time the event loop. The workload it imports is a
    // path the axis passes from its own `PAIRS` table, never user input.
    files: ["benchmarks/fixtures/runtime/harness.mjs"],
    rules: {
      "reliability/no-await-in-loop": "off",
      "node-security/no-unsafe-dynamic-require": "off",
      "node-security/no-dynamic-dependency-loading": "off",
    },
  },
  {
    // Spawned as programs, never imported: each is one variant of the same trivial CLI,
    // and the floor row (`node.mjs`) deliberately has no parser and so no import at all.
    files: ["benchmarks/fixtures/cold-start/**"],
    rules: {
      "import-next/no-unused-modules": "off",
      "import-next/unambiguous": "off",
      // `dotenv.parse(...)`: the same call dotenv's own README shows.
      "import-next/no-named-as-default-member": "off",
    },
  },
  {
    // yargs' `extends` contract: a config file names another config *module*, and the
    // parser loads it by that name. The specifier is the user's own config talking about
    // the user's own filesystem — there is no static import that expresses "whatever
    // `extends` says", so reproducing yargs here means reproducing the dynamic load.
    files: [
      "packages/burgee/src/yargs-parser.ts",
      "packages/burgee/src/yargs/utils.ts",
    ],
    rules: {
      "node-security/no-dynamic-dependency-loading": "off",
      "node-security/no-dynamic-require": "off",
    },
  },
  {
    // The one line the compatibility gate turns on. `COMPAT_TARGET` is not ambient input:
    // run.ts sets it on the child it spawns (`env: { ...process.env, COMPAT_TARGET: target }`),
    // so the value is this harness naming its own grading target. compat-oracle is
    // `private: true` and never published.
    files: ["packages/compat-oracle/src/shim.ts"],
    rules: { "node-security/no-unsafe-dynamic-require": "off" },
  },
  {
    // The dependents ranker calls three public APIs with no key and no quota to spare:
    // one request at a time, with a pause between pages, is the politeness the sources ask
    // for. Sequential await is the contract (ponytail: parallelise past 2k candidates).
    files: ["scripts/rank-dependents.ts"],
    rules: { "reliability/no-await-in-loop": "off" },
  },
  // ── Harness and demo packages (intent cli-testing-harness) ────────────────
  {
    // Tests that prove console capture must call console.
    files: ["**/*.test.ts"],
    rules: {
      "operability/no-console-log": "off",
      "operability/no-debug-code-in-production": "off",
    },
  },
  {
    // Two of the three files allowed to touch `process` (process-reference-lock.test.ts):
    // the real runtime's exit, and the harness's env/console swap by enumerated keys.
    // The third, burgee/src/index.ts, has its own block above.
    files: [
      "packages/burgee/src/runtime.ts",
      "packages/burgee/src/testing-helpers.ts",
    ],
    rules: {
      "operability/no-process-exit": "off",
      "secure-coding/detect-object-injection": "off",
      "maintainability/no-missing-error-context": "off",
      "reliability/no-missing-error-context": "off",
    },
  },
  {
    // truepass reads its AST types from `eslint` (an optional peer) and `estree` (types only,
    // no runtime module). Under verbatimModuleSyntax an inline type specifier emits
    // `import {} from 'estree'`, which fails to resolve at run time, and would load ESLint
    // into the `truepass diff` CLI that never needs it. Type-only imports stay top-level.
    files: ["packages/truepass/src/**/*.ts"],
    rules: { "import-next/consistent-type-specifier-style": "off" },
  },
  {
    // Measured 2026-09-07: under verbatimModuleSyntax an inline type specifier
    // (`import { type X } from './m.js'`) emits `import {} from './m.js'` — a real
    // module load for no value, worth ~5ms of startup here. A type-only import must
    // be top-level so it erases completely.
    files: [
      "packages/burgee/src/execute.ts",
      "packages/burgee/src/help.ts",
      "packages/burgee/src/schema.ts",
    ],
    rules: { "import-next/consistent-type-specifier-style": "off" },
  },
  {
    // Config discovery loads the user's own config file: a JSON read, or a dynamic import
    // of a JavaScript config — that import is the feature (V6, yargs #2234), not a
    // dependency loaded by name. `extends` parents are awaited in order because order is the
    // merge semantics (V7). ConfigError takes its message first, like UsageError (FP 10).
    files: [
      "packages/burgee/src/config.ts",
      "packages/seniority/src/config.ts",
    ],
    rules: {
      "node-security/no-dynamic-dependency-loading": "off",
      "node-security/no-dynamic-require": "off",
      "reliability/no-await-in-loop": "off",
      "maintainability/no-missing-error-context": "off",
      "reliability/no-missing-error-context": "off",
      "maintainability/no-unhandled-promise": "off",
      "reliability/no-unhandled-promise": "off",
    },
  },
  {
    // The request loop awaits each JSON-RPC message before reading the next: stdio MCP
    // is ordered, and a tool call runs a command whose output must not interleave with
    // another's.
    files: ["packages/burgee/src/mcp.ts"],
    rules: {
      "reliability/no-await-in-loop": "off",
    },
  },
  {
    // Plugin hooks run strictly in order — `enforce: 'pre'`, then unordered, then
    // `'post'` — and a hook may depend on what an earlier one did. Sequential await
    // is the contract, not an oversight.
    files: ["packages/burgee/src/manifest.ts"],
    rules: {
      "reliability/no-await-in-loop": "off",
    },
  },
  {
    // FP 13: no-missing-error-context reads `throw new Error(message)` as an error without
    // a message when the message arrives through a variable built two lines earlier.
    // The brand CLI composes a multi-line contrast report and throws it. Tracked upstream.
    // flagstaff's cli.ts rethrows what is not a PluginError untouched (`throw e`), which
    // the rule reads as an error without a message. Same shape in plugin.ts: `lookup()`
    // takes the error's code as a parameter, so the first argument to `new PluginError` is
    // a variable and the rule stops looking — the message and the fix are right there in
    // arguments two and three.
    files: [
      "packages/burgee/src/cli.ts",
      "packages/flagstaff/src/cli.ts",
      "packages/flagstaff/src/plugin.ts",
    ],
    rules: {
      "maintainability/no-missing-error-context": "off",
      "reliability/no-missing-error-context": "off",
    },
  },
  {
    // A package's `bin` entry has no exports by design: it is the program, not a module.
    // Every package has one since 2026-09-22 — each plugin host grew a `check` command — so
    // this is the same rule `packages/*/src/bin.ts` already carries, stated for the other name.
    files: ["packages/*/src/cli.ts"],
    rules: { "import-next/no-unused-modules": "off" },
  },
  {
    // A side-effect entry exports nothing by design: importing it *is* the call, as
    // `dotenv/config` does. Each is listed in its package's `sideEffects`. The rule reports
    // these at 1:1 since the plugin bumps in #1238, where no next-line
    // disable can reach, so they are named here instead.
    files: ["packages/seniority/src/dotenv-config.ts"],
    rules: { "import-next/no-unused-modules": "off" },
  },
  {
    // A plugin is a default-exported object: every host reads `loaded.default ?? loaded`, so
    // the default export is the contract, not a style choice. And a plugin is data — a rank,
    // an interval, a code-point range — so its numbers are values, not magic.
    files: ["examples/plugins/**"],
    rules: {
      "import-next/no-default-export": "off",
      "conventions/no-magic-numbers": "off",
    },
  },
  {
    // FP 8 (also seen in scripts/run-evals.ts): no-unhandled-promise fires on every call
    // to a function-typed *parameter* inside an async function, assuming it returns a
    // promise. The writer parameter returns void. Tracked in the eslint monorepo.
    // dev.ts is the same finding from the other side: it orchestrates promises by design,
    // and every one it creates is returned to the caller or chained into `chain`, whose
    // catch reports; the rule flags each assignment as unhandled.
    // mcp.ts's `reply` is exactly the writer-parameter shape, now called from the async
    // `serve` loop `startMcp` split out.
    // flagstaff's `check` command has the same writer parameter, plus a top-level
    // `main().then(ok, fail)` whose second argument is the handler the rule looks for.
    files: [
      "packages/compat-oracle/src/report.ts",
      "packages/burgee/src/dev.ts",
      "packages/burgee/src/mcp.ts",
      "packages/flagstaff/src/cli.ts",
    ],
    rules: {
      "maintainability/no-unhandled-promise": "off",
      "reliability/no-unhandled-promise": "off",
    },
  },
  {
    // A package's bin entry is executed, never imported, so it exports nothing.
    files: ["packages/*/src/bin.ts"],
    rules: { "import-next/no-unused-modules": "off" },
  },
  {
    // burgee owns the process: a CLI framework's whole job is to parse, run and
    // exit with the E1 contract. `exit` is injectable (RunOptions.exit) so tests
    // never touch the real one; the default has to call process.exit.
    files: [
      "packages/burgee/src/execute.ts",
      "packages/burgee/src/precedence.ts",
    ],
    rules: {
      "operability/no-process-exit": "off",
      "secure-coding/detect-object-injection": "off",
      // FP 10: UsageError's first parameter *is* the message and reaches super();
      // the rule only recognises `new Error(...)`.
      "maintainability/no-missing-error-context": "off",
      "reliability/no-missing-error-context": "off",
    },
  },
  {
    // The shim exists to load a target chosen at run time — that dynamic import is
    // the entire compatibility mechanism, not an oversight.
    files: ["packages/compat-oracle/src/shim.ts"],
    rules: {
      "node-security/no-dynamic-dependency-loading": "off",
      "node-security/no-dynamic-require": "off",
      "import-next/no-default-export": "off",
    },
  },
  {
    // A package entry re-exports its modules; that is what an entry is for.
    files: ["packages/*/src/index.ts"],
    rules: { "import-next/no-barrel-file": "off" },
  },
  {
    // linegauge's default export *is* its compatibility contract (design R8, floor Y3):
    // `string-width`'s default is a default, so `overrides: { "string-width":
    // "npm:linegauge@^1" }` only resolves if ours is one too. Named exports are also
    // published beside it; this is the one that has to exist under that name.
    files: ["packages/linegauge/src/index.ts"],
    rules: { "import-next/no-default-export": "off" },
  },
  {
    // Executable entry points import their own module and export nothing.
    files: ["examples/*/src/bin.ts"],
    rules: {
      "import-next/no-barrel-import": "off",
      "import-next/no-unused-modules": ["error", { allowImportOnly: true }],
    },
  },
  {
    // `burgee/commander` is commander 15 ported method for method and graded by
    // commander's own 1,362 tests (compat-oracle). Its shape — one EventEmitter subclass,
    // the `_`-prefixed package-level fields the upstream tests reach for, the long parse
    // loop, process.exit when no exitOverride is set — *is* the specification, so the
    // structural rules that would reshape it are off here. The oracle is the check.
    // `burgee/yargs` is yargs 18 (with yargs-parser 22, cliui 9 and y18n 5) ported the same
    // way and graded by yargs' own 804 tests; the same rules are off for the same reason.
    // flagstaff/ora is ora 9 — its eight dependencies folded in with it — graded by ora's
    // own 99 tests, and flagstaff/log-update is log-update 8 graded by its own 99, with
    // the wrap-ansi port beside it — the same structural rules are off for all of them.
    // flagstaff/boxen is boxen 8 graded by its own 84, and flagstaff/cli-table3 is
    // cli-table3 0.6.5 graded by its own 33. The table port is the strongest case for this
    // block: it is a layout algorithm indexed by x/y coordinates and loop counters
    // throughout, so `detect-object-injection` fires on every one of them — a rule whose
    // own guidance exempts "a numeric index" but which cannot see that it is looking at
    // one. Reshaping the port to satisfy it would change the drawing, and the drawing is
    // the contract the 33 measure.
    files: [
      "packages/burgee/src/commander.ts",
      "packages/burgee/src/commander/**/*.ts",
      // Hoisted out of `commander/` when the front-ends became directories, because a
      // Damerau-Levenshtein distance is neither host's and the engine's `unknown-option.ts`
      // uses it too. It is still commander's port, still graded by commander's own suite,
      // and reshaping it to satisfy a complexity budget would change what those tests see.
      "packages/burgee/src/suggest.ts",
      // meow's option contract, graded by meow's own 148 cases. Its shape is the suite's —
      // the validation order, which errors throw and which print and exit, and the wording of
      // each — so splitting `meow()` to satisfy a complexity budget would be reshaping a port
      // to please a rule, which is the move every other entry in this list exists to refuse.
      "packages/burgee/src/meow.ts",
      "packages/burgee/src/meow/**/*.ts",
      "packages/burgee/src/yargs.ts",
      "packages/burgee/src/yargs-helpers.ts",
      "packages/burgee/src/yargs-parser.ts",
      "packages/burgee/src/yargs/**/*.ts",
      // yargs 17's `index.cjs`, the singleton, as written: it copies each instance member onto
      // the exported function by name (`previous-majors` R4).
      "packages/burgee/src/yargs/v17.cts",
      "packages/flagstaff/src/ora.ts",
      "packages/flagstaff/src/log-update.ts",
      // Moved to `linegauge` with the port itself (F1). It is still wrap-ansi 10 line for
      // line, still graded differentially against the real `wrap-ansi`, and reshaping it to
      // satisfy a rule would change what that grader sees.
      "packages/linegauge/src/wrap.ts",
      "packages/linegauge/src/width.ts",
      // The style stack, extracted from `wrap.ts` when `slice` needed it. Same code, same
      // port, same grader — the exemption follows the lines, not the filename.
      "packages/linegauge/src/style.ts",
      // slice-ansi 9's tokenizer and walk, ported when its suite moved from 15 cases to 104
      // (burgee#317) and graded by all 104. The walk is one loop over tokens with the state
      // those cases read (pending openers, an open link and where it was written), and the
      // state is locals rather than an object because property names survive minification
      // and cost the bundle 766 B. The exemption follows the port, as it does for `wrap.ts`.
      "packages/linegauge/src/slice.ts",
      "packages/flagstaff/src/boxen.ts",
      "packages/flagstaff/src/cli-table3.ts",
    ],
    rules: PORTED,
  },
  {
    files: [
      // controlroom/ink is ink 6.8 on React's own reconciler, graded by ink's own suite (576 of
      // 584 cases) and by @inkjs/ui's (103 / 103) through `compat-oracle`. Its flexbox subset
      // is yoga's `CalculateLayout` step for step — the long layout pass, yoga's eight-argument
      // calls, edges indexed 0–3 — and its key decoder is ink's tables of sequences and kitty
      // code points; reshaping either to satisfy a rule would change the cells and keys those
      // suites compare. The same structural rules are off for the same reason. Tests are not.
      "packages/controlroom/src/ink/*.ts",
      // seniority/dotenv is dotenv 18.0.5 ported from `lib/main.js`, `config.js`, `cli.js` and
      // `lib/spawn-command.js`, graded by dotenv's own suite (179 / 179). `parseFast` is
      // upstream's character scanner with its index arithmetic as written, `configDotenv` its
      // option resolution in upstream's order, and `dotenv run` its argv loop and signal
      // forwarding; the debug and injected lines are on the console streams the suite stubs.
      // `seniority/dotenv/config` exports nothing because `dotenv/config` exports nothing.
      // Tests are not exempt.
      "packages/seniority/src/dotenv*.ts",
    ],
    // Oxlint has no `!(…)` in a glob.
    excludeFiles: ["**/*.test.ts"],
    rules: PORTED,
  },
  {
    // `import yargs from 'burgee/yargs'` is the drop-in: yargs' entry is a default export
    // and every program written for it imports it that way.
    files: [
      "packages/burgee/src/yargs.ts",
      "packages/burgee/src/yargs-parser.ts",
      // yargs 17's two entries (`previous-majors` R3): `import yargs from 'yargs'` and
      // `import yargs from 'yargs/yargs'` are default imports in a program on 17.
      "packages/burgee/src/yargs/v17.ts",
      "packages/burgee/src/yargs/v17-yargs.ts",
      // `import meow from 'burgee/meow'` is the drop-in for the same reason: meow's entire
      // API is one default-exported function, and every program written for it imports it
      // that way.
      "packages/burgee/src/meow.ts",
      "packages/flagstaff/src/ora.ts",
      "packages/flagstaff/src/log-update.ts",
      "packages/flagstaff/src/boxen.ts",
      "packages/flagstaff/src/cli-table3.ts",
      // Not a drop-in but the description of one: `react-reconciler`'s entry *is* a default
      // export (the factory), and this declaration types the import controlroom/ink makes of it.
      "packages/controlroom/src/ink/*.d.ts",
    ],
    rules: { "import-next/no-default-export": "off" },
  },
  {
    // `roundel/chalk` is chalk 6 (roundel design R6): `import chalk from 'roundel/chalk'` is
    // the drop-in, so its entry is a default export; the SGR tables are chalk's numbers as
    // written (naming each would double the file the R8 ceiling measures); the chain is a
    // Proxy whose keys come from those tables, and a link is a builder that builds the next
    // link — the recursion *is* the chain. chalk's own suite is the check.
    files: ["packages/roundel/src/chalk.ts"],
    rules: {
      "import-next/no-default-export": "off",
      "conventions/no-magic-numbers": "off",
      "secure-coding/detect-object-injection": "off",
      // Added 2026-09-08 with R2's revision. These two files are the whole of what
      // `roundel/chalk` weighs besides the SGR tables, and R8 caps that graph at chalk
      // 6.0.0's own 9,370 bytes while capping `roundel/tokens` at picocolors' 3.3 KB —
      // both of which reach `policy.ts`. `tsc` indents a nested ternary one step per
      // branch and splits every `if (…) return …` across two lines, so the statement form
      // of these level tables costs hundreds of published bytes against ceilings measured
      // in hundreds. The ternary chains are colour-level decision tables, read top to
      // bottom; `src/policy.test.ts` covers every branch of them, row by row.
      "maintainability/no-nested-ternary": "off",
      // FP: `rgbToAnsi256(...rgb)` in `open()`, where the ternary above it has already
      // narrowed `rgb` to a tuple. The rule does not follow the narrowing.
      "reliability/no-missing-null-checks": "off",
    },
  },
  {
    // `roundel/supports-color` is supports-color 11 (`supports-color-drop-in` R2): its entry is a
    // default export, and `level()` is supports-color's decision table in supports-color's order,
    // one row per line, which its suite and `supports-color.test.ts` (differential, against
    // supports-color's own source) hold row by row. The numbers are supports-color's: the levels
    // 0–3 and the Windows builds that first had 256 colours and truecolor. Splitting the table
    // into helpers would hide the order the suite asserts, and a statement per branch costs bytes
    // against supports-color's own, which R4 holds it under.
    files: ["packages/roundel/src/supports-color.ts"],
    rules: {
      "import-next/no-default-export": "off",
      "conventions/no-magic-numbers": "off",
      "maintainability/no-nested-ternary": "off",
      "maintainability/cognitive-complexity": "off",
    },
  },
  {
    // `roundel/yoctocolors` is yoctocolors 2.2.0 (`colour-facades` R3), line for line: its default
    // export is yoctocolors' `export * as default`, which is this module's own namespace, so the
    // file names itself once; the numbers are yoctocolors' SGR open and close codes, one style a
    // line, which its `test.js` asserts byte for byte (naming each would double the file the
    // subpath-weight lock holds under yoctocolors' own bytes). With colour off, each style gets
    // its own identity function, as yoctocolors' formatter makes one per style, so no two
    // styles are the same function.
    files: ["packages/roundel/src/yoctocolors.ts"],
    rules: {
      "import-next/no-self-import": "off",
      "conventions/no-magic-numbers": "off",
      "maintainability/consistent-function-scoping": "off",
    },
  },
  {
    // `roundel/kleur/colors` is kleur 4.1.5's `colors.mjs` (`colour-facades` R1), one style a line:
    // the numbers are kleur's SGR open and close codes, which its `test/colors.js` asserts byte for
    // byte (naming each would double the file the subpath-weight lock holds under kleur's bytes),
    // and each style is kleur/colors' one nested-ternary expression, which statements would outweigh.
    files: ["packages/roundel/src/kleur-colors.ts"],
    rules: { "conventions/no-magic-numbers": "off", "maintainability/no-nested-ternary": "off" },
  },
  {
    // `roundel/policy` is the floor every subpath stands on, so its bytes are multiplied by
    // every R8 ceiling in the package. See the note on `chalk.ts` above for why its level
    // tables are ternary chains rather than statements.
    files: ["packages/roundel/src/policy.ts"],
    rules: { "maintainability/no-nested-ternary": "off" },
  },
  {
    // X7 fixture: the commander demo built on burgee/commander through commander's own
    // types. The one cast *is* the drop-in claim, and commander-parity.test.ts proves it
    // byte for byte — a structural interface here would restate commander's typings.
    files: [
      "examples/demo-cli-commander/src/burgee.ts",
      "examples/conformance/src/hosts.ts",
    ],
    rules: {
      "reliability/no-unsafe-type-narrowing": "off",
    },
  },

  // ── oxmutate (intent oxmutate) ─────────────────────────────────────────────
  {
    // A server (`child.ts`) is a process the coordinator forks, not a module. It loads the
    // project's own Vitest by the path `resolveEsm` finds from the project root, as Stryker's
    // vitest-runner does: a static import would load the Vitest beside oxmutate, and two Vitests
    // in one process disagree about the current test. And it starts Vitest once at a time, file
    // after file, stopping at the first that kills the mutant: the server holds one Vitest and
    // one armed mutant.
    files: ["packages/oxmutate/src/child.ts"],
    rules: {
      "node-security/no-dynamic-dependency-loading": "off",
      "reliability/no-await-in-loop": "off",
    },
  },
  {
    // oxmutate's process seam. A server exits itself, through this `exit`: on `close` after a
    // grace period, because a worker stuck in a runaway mutant never lets `vitest.close()`
    // settle, and on `disconnect`, because servers whose coordinator was gone were found
    // spinning 11 hours later (2026-10-27).
    files: ["packages/oxmutate/src/runtime.ts"],
    rules: { "operability/no-process-exit": "off" },
  },
  {
    // The command runner's and the type checker's workers each take the next mutant (or batch)
    // when their process exits: one process per worker at a time is the concurrency, so each
    // await in the loop is the point. A crossed-file batch re-checks one mutant at a time.
    files: ["packages/oxmutate/src/command-runner.ts", "packages/oxmutate/src/checker.ts"],
    rules: { "reliability/no-await-in-loop": "off" },
  },
  {
    // The runner is what `test.runner` names, and Vitest instantiates the module's default
    // export, so the default export is the contract; it imports the project's Vitest by resolved
    // path for the reason `child.ts` does. Its awaits run in a test's own order: `beforeEach`
    // outer suite first, `afterEach` and cleanups in reverse, and one test's mutants one after
    // another on one context, each followed by the canary that says whether it left state
    // behind. `runTask` keeps that loop, the canary and the final unmutated run in one function
    // because all three share the test's context, its cleanups and the attempt count.
    files: ["packages/oxmutate/src/runner.ts"],
    rules: {
      "import-next/no-default-export": "off",
      "node-security/no-dynamic-dependency-loading": "off",
      "reliability/no-await-in-loop": "off",
      "maintainability/cognitive-complexity": "off",
    },
  },
  {
    // The 2026-09-07 measurement above, with a sharper edge: under verbatimModuleSyntax
    // `import { type Unit } from './child.js'` emits `import {} from './child.js'`, and
    // `child.ts` is a server's entry point — it reads argv, starts Vitest and listens for IPC at
    // its top level, so the coordinator and the scheduler would each start one. `reports.ts`
    // would load the coordinator for its types.
    files: [
      "packages/oxmutate/src/coordinator.ts",
      "packages/oxmutate/src/scheduler.ts",
      "packages/oxmutate/src/reports.ts", "packages/oxmutate/src/vite.ts"],
    rules: { "import-next/consistent-type-specifier-style": "off" },
  },
  {
    // The pool's slots run concurrently, one `Promise.all` over them; inside a slot the awaits
    // are one server taking one unit at a time — ready, run, outcome, next. A server holds one
    // warm Vitest, so a slot awaiting two units at once would run both on the same instance.
    files: ["packages/oxmutate/src/scheduler.ts"],
    rules: { "reliability/no-await-in-loop": "off" },
  },
  {
    // `run()` is the run's pipeline, phase by numbered phase (instrument, dry run, reuse, warm
    // units, verdicts, isolated re-runs, flaky re-runs, score), and the phases share the run's
    // maps; it reads top to bottom, and splitting it would pass a dozen of them through
    // parameters. Its numbers are the run's tuning — budgets, factors and caps, the measured ones
    // beside the comment that dates them (3x the covering test's time, not Stryker's 1.5x,
    // 2026-10-27) — and the limits on what an error message quotes. The flaky re-runs await one
    // round before the next because a mutant is flaky when the rounds disagree. Its records are
    // keyed by repository-relative paths and mutant ids the run made itself.
    files: ["packages/oxmutate/src/coordinator.ts"],
    rules: {
      "maintainability/cognitive-complexity": "off",
      "conventions/no-magic-numbers": "off",
      "reliability/no-await-in-loop": "off",
      "secure-coding/detect-object-injection": "off",
    },
  },
  {
    // oxmutate reads the project's Stryker or oxmutate config: a JSON read, or a dynamic import
    // of a JavaScript config, the feature burgee's config discovery has above. `loadOptions` is
    // the option table, one key a line, and the rule counts each key's `??` default as a branch.
    // The two directive patterns are Stryker's `// Stryker disable next-line` grammar, run over
    // one line of the project's own source at a time, and backtracking can only begin after the
    // literal `disable next-line`: the worst case is a comment written to be slow.
    files: ["packages/oxmutate/src/config.ts"],
    rules: {
      "node-security/no-dynamic-dependency-loading": "off",
      "maintainability/cognitive-complexity": "off",
      "secure-coding/no-redos-vulnerable-regex": "off",
    },
  },
  {
    // `globToRegExp` builds its RegExp from the glob it has just translated: every literal
    // character escaped, and the only quantifiers the ones the translator writes (`[^/]*`, `.*`,
    // `(?:.*/)?`). The pattern is the function's own output, not input passed through.
    files: ["packages/oxmutate/src/files.ts"],
    rules: { "secure-coding/detect-non-literal-regexp": "off" },
  },
  {
    // T6 polls for the servers its run has forked: each pass waits 50 ms and then looks, so the
    // await is the polling interval, not work that could run at once.
    files: ["packages/oxmutate/src/e2e.test.ts"],
    rules: { "reliability/no-await-in-loop": "off" },
  },
  {
    // The measurement scripts are programs, run by hand or by each other (`metrics.mjs` runs
    // `compare-reports.mjs`), never imported, and what they print is their result: a JSON
    // record, and under it the indented list of disagreements.
    files: [
      "packages/oxmutate/bench/ab.mjs",
      "packages/oxmutate/bench/burgee-pair.mts",
      "packages/oxmutate/bench/compare-reports.mjs",
      "packages/oxmutate/bench/container-corpus.mjs",
      "packages/oxmutate/bench/container.mjs",
      "packages/oxmutate/bench/metrics.mjs",
      "packages/oxmutate/bench/spec-closeout.mts",
    ],
    rules: {
      "import-next/no-unused-modules": "off",
      "operability/no-console-log": "off",
      "operability/no-debug-code-in-production": "off",
      "conventions/no-console-spaces": "off",
    },
  },
  {
    // The pair runs Stryker exactly as `scripts/mutation.ts full` does by importing that script's
    // own config and wrapper, so the root script, extension and all, is the dependency, stated: a
    // copy here would grade oxmutate against a Stryker set up unlike the one CI runs.
    files: ["packages/oxmutate/bench/burgee-pair.mts"],
    rules: {
      "import-next/extensions": "off",
      "import-next/no-relative-packages": "off",
      "import-next/no-relative-parent-imports": "off",
    },
  },
  {
    // The Regex parity check is a program run by hand: it loads Stryker's weapon-regex (a
    // dev-time install, Scala.js, CommonJS only) beside the native core's output for the same
    // patterns, recurses into each regex AST, and exits non-zero on a difference. Nothing
    // imports it, and nothing it loads ships.
    files: ["packages/oxmutate/native/scripts/regex-parity.mjs"],
    rules: {
      "import-next/no-unused-modules": "off",
      "import-next/no-commonjs": "off",
      "import-next/no-extraneous-dependencies": "off",
      "node-security/no-dynamic-dependency-loading": "off",
      "maintainability/cognitive-complexity": "off",
      "secure-coding/no-unchecked-loop-condition": "off",
      "operability/no-process-exit": "off",
      "conventions/no-magic-numbers": "off",
      "operability/no-console-log": "off",
      "operability/no-debug-code-in-production": "off",
    },
  },
  {
    // A replay test that runs inside closeout, not here: spec-closeout.mts copies it into
    // closeout's .mutation/ for the run, where `../src/cursor.js` is closeout's own file and
    // `oxmutate/spec` resolves from the workspace. Neither is a dependency of oxmutate's.
    files: ["packages/oxmutate/bench/spec/cursor-replay.test.ts"],
    rules: {
      "import-next/no-extraneous-dependencies": "off",
      "import-next/no-relative-parent-imports": "off",
    },
  },
  {
    // The end-to-end fixtures are tiny projects the e2e tests run the built CLI in: each spec is
    // a Vitest entry, never imported, and each fixture's package.json declares nothing because
    // Vitest resolves from the workspace, as it does for every package here.
    files: ["packages/oxmutate/test/fixtures/**"],
    rules: {
      "import-next/no-unused-modules": "off",
      "import-next/no-extraneous-dependencies": "off",
    },
  },
  {
    // B1's oxmutate arm copies this project into a scratch directory for the agent to mutate
    // (D-20261101-b1-oxmutate-arm). Its numbers are the fixture: the boundary at 18 and the two
    // ages either side of it decide which mutants survive, and the task checks name them.
    files: ["benchmarks/fixtures/oxmutate/**"],
    rules: {
      "import-next/no-unused-modules": "off",
      "import-next/no-extraneous-dependencies": "off",
      "conventions/no-magic-numbers": "off",
    },
  },
  {
    // Each of these specs *is* its misbehaviour: `spin` loops for ever so a server is mid-runaway
    // when its coordinator is killed, and `slow` stalls 4 s, past the warm watchdog and the first
    // isolated budget but inside 3x that.
    files: [
      "packages/oxmutate/test/fixtures/spin/src/spin.spec.ts",
      "packages/oxmutate/test/fixtures/slow/src/one.spec.ts",
      "packages/oxmutate/test/fixtures/slow-survivor/src/one.spec.ts",
    ],
    rules: {
      "secure-coding/no-unchecked-loop-condition": "off",
      "conventions/no-magic-numbers": "off",
    },
  },
  {
    // The `ink` shim each Ink example installs as `"ink": "file:./ink"`: one line,
    // `export * from 'controlroom/ink'`, so ink-spinner's and ink-text-input's peer on `ink`
    // is met without a second ink. controlroom is a dependency of the example that owns the
    // shim; declaring it again in the shim's own manifest would add a second install path
    // for the very package the drop-in exists to make the only one.
    files: ["examples/*/ink/index.js"],
    rules: { "import-next/no-extraneous-dependencies": "off" },
  },
  {
    // import-next 4 turns on no-anonymous-default-export. Runtime source never default-exports,
    // so it stays on there (the disabled-rules ceiling holds at 48). Each file below hands its
    // tool an anonymous object or function by that tool's own contract: a config, a benchmark
    // workload in its upstream README's shape, or a plugin example.
    files: ["**/*.config.{js,mjs,ts,mts}", "benchmarks/fixtures/**", "examples/plugins/**"],
    rules: { "import-next/no-anonymous-default-export": "off" },
  },
  {
    // `vitest.config.ts` is the tool's own name for its file. An override, because Oxlint passes
    // options on as JSON and the rule takes a pattern only as a RegExp.
    files: ["**/*.config.{js,mjs,ts,mts}"],
    rules: { "conventions/filename-case": "off" },
  },
  ],
};
