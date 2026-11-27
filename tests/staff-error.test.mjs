import test from 'node:test';
import assert from 'node:assert/strict';
import { staffAccessResponse } from '../lib/staff-error.mjs';

test('authorization backend failures return a generic Japanese response', async () => {
  const response = await staffAccessResponse(async () => { throw new Error('SQLITE_ERROR private table'); });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: '認証情報を確認できませんでした。時間をおいて再試行してください' });
});
