import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWriteRequest } from '../lib/write-request.mjs';

const url = 'https://silk-screen-inventory.hherocl278.chatgpt.site/api/inventory';
const request = headers => new Request(url, { method: 'POST', headers, body: '{}' });

test('accepts same-origin JSON writes', () => {
  assert.equal(validateWriteRequest(request({ Origin: new URL(url).origin, 'Content-Type': 'application/json; charset=UTF-8' })), null);
});

test('rejects cross-origin, missing, and opaque origins', () => {
  for (const origin of ['https://attacker.example', 'null', undefined]) {
    const headers = { 'Content-Type': 'application/json' };
    if (origin) headers.Origin = origin;
    assert.equal(validateWriteRequest(request(headers))?.status, 403);
  }
});

test('rejects simple browser content types and missing content type', () => {
  for (const contentType of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', undefined]) {
    const headers = { Origin: new URL(url).origin };
    if (contentType) headers['Content-Type'] = contentType;
    assert.equal(validateWriteRequest(request(headers))?.status, 415);
  }
});
