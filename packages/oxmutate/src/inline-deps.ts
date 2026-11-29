/**
 * Which dependencies a `static` server inlines: every one but oxmutate's own files.
 *
 * `server.deps.inline: true` makes a module-registry reset re-evaluate dependencies too
 * (staticwarm.qnt, INLINE). It also sent oxmutate's runner and the modules it imports through Vite.
 * Installed in the project that was harmless, but run from outside it (`npx oxmutate` from npx's
 * cache) under a DOM environment such as jsdom, no mutant unit ever reported, and every mutant
 * became a RuntimeError with no reason (burgee#1923). The runner is oxmutate's, not the project's:
 * Node loads it, wherever it is installed.
 */
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A `server.deps.inline` pattern matching every module id outside `ownDir` (oxmutate's dist). */
export function inlineAllBut(ownDir: string): RegExp {
  const dir = ownDir.replaceAll('\\', '/').replace(/\/+$/, '');
  // eslint-disable-next-line secure-coding/detect-non-literal-regexp -- the one run-time part is oxmutate's own install directory, escaped above
  return new RegExp(`^(?!.*${escape(dir)}/)`);
}
