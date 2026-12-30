import assert from 'node:assert/strict';
import test from 'node:test';
import { params } from '../src/params.js';

const cases = {
  campaign: {
    valid: ['1', '42', String(Number.MAX_SAFE_INTEGER)],
    invalid: ['', '0', '01', '-1', '1.5', '1e2', ' 1', '9007199254740992']
  },
  invite: {
    valid: ['AA_02-z'],
    invalid: ['', 'two words', 'a/b', 'abc=', '?#']
  },
  slug: {
    valid: ['npc-2', 'Ночной город', 'file.name'],
    invalid: ['.', '..', 'a/b', 'a\\b', '%2F', 'a\0b']
  }
};

for (const [name, { valid, invalid }] of Object.entries(cases)) {
  const schema = params[/** @type {keyof typeof params} */ (name)]['~standard'];
  test(name + ' preserves valid route segments', async () => {
    for (const value of valid) assert.deepEqual(await schema.validate(value), { value });
  });
  test(name + ' rejects invalid route segments', async () => {
    for (const value of invalid) assert.ok((await schema.validate(value)).issues?.length, value);
  });
}
