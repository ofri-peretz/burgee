import { expect, it } from 'vitest';

import { armed } from './armed.js';

it('stays unarmed', () => {
  if (armed) process.kill(process.pid, 'SIGKILL');
  expect(armed).toBe(false);
});
