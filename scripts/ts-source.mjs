/**
 * `node --import ./scripts/ts-source.mjs <script>.ts`: run our TypeScript with nothing installed.
 * Node strips the types itself; what it lacks is TypeScript's way of naming a relative file, `./x`
 * or `./x.js` for `./x.ts`. Only a relative specifier that does not resolve as written is retried.
 *
 * A package import is refused even when it is installed, so a script that would fail in the job
 * without `npm ci` fails the same way on a developer's machine.
 */
import { isBuiltin, registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (!/^(\.|\/|file:)/.test(specifier) && !isBuiltin(specifier)) {
      throw new Error(`ts-source: '${specifier}' needs an install, and this script runs without one (from ${context.parentURL})`);
    }
    try {
      return next(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      return next(`${specifier.replace(/\.js$/, '')}.ts`, context);
    }
  },
});
