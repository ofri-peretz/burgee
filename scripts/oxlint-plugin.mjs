// The rules oxlint.config.ts loads from this repo: truepass's own, from its dist (dogfooded, not
// installed from npm), and `no-restricted-syntax`, which Oxlint does not have.
// oxlint-disable-next-line import-next/no-relative-packages -- the lint runs this checkout's own build of truepass, not the published one
import { rules } from '../packages/truepass/dist/eslint.js';

const noRestrictedSyntax = {
  meta: { schema: false },
  create: (context) => Object.fromEntries(context.options.map(({ selector, message }) => [selector, (node) => context.report({ node, message })])),
};

const plugin = { meta: { name: 'truepass' }, rules: { ...rules, 'no-restricted-syntax': noRestrictedSyntax } };

// oxlint-disable-next-line import-next/no-default-export -- Oxlint loads a plugin from its default export
export default plugin;
