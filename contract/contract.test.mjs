/** `cases.jsonl` is what every burgee answers, in any language. The JavaScript one is checked here. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { defineCommand, defineProgram, run } from 'burgee';

import { cases, play } from './record.mjs';

const burgee = { defineCommand, defineProgram, run };
const answerOf = ({ code, stdout, stderr, fired }) => ({ code, stdout, stderr, ...(fired && { fired }) });

for (const given of cases) {
  test(`${JSON.stringify(given.env ?? {})} demo ${given.argv.join(' ')}`, async () => {
    assert.deepEqual(await play(burgee, given), answerOf(given));
  });
}

test('a burgee that does nothing fails every case', async () => {
  const idle = { ...burgee, run: () => Promise.resolve() };
  const got = await Promise.all(cases.map((given) => play(idle, given)));
  for (const [at, given] of cases.entries()) assert.notDeepEqual(got[at], answerOf(given), given.argv.join(' '));
});
