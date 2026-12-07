import test from 'node:test';
import assert from 'node:assert/strict';
import { createPortalRequester } from '../src/services/request.js';

const goodResponse = data => ({ ok: true, status: 200, json: async () => data });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('a stuck authentication refresh ends with an actionable timeout before fetching', async () => {
  let fetched = false;
  const request = createPortalRequester('', async () => { fetched = true; return goodResponse([]); });
  await assert.rejects(request('/admin/users', { getIdToken: () => new Promise(() => {}) }, { timeout: 15 }),
    error => error.code === 'AUTHENTICATION_TIMEOUT' && /sign in again/.test(error.message));
  assert.equal(fetched, false);
});

test('parallel staff/app searches share a token read and never force a refresh', async () => {
  let resolveToken;
  const forceFlags = [];
  const user = { getIdToken: flag => { forceFlags.push(flag); return new Promise(resolve => { resolveToken = resolve; }); } };
  const urls = [];
  const request = createPortalRequester('https://api.example', async (url, options) => {
    urls.push(url); assert.equal(options.headers.Authorization, 'Bearer cached-token');
    return goodResponse([]);
  });
  const staff = request('/admin/users?account_type=staff', user);
  const app = request('/admin/users?account_type=app', user);
  await Promise.resolve(); resolveToken('cached-token');
  await Promise.all([staff, app]);
  assert.deepEqual(forceFlags, [undefined]);
  assert.equal(urls.length, 2);
});

test('a token arriving after the timeout cannot start a late request and retry gets a fresh attempt', async () => {
  let resolveLate;
  let calls = 0; let fetched = 0;
  const user = { getIdToken: () => ++calls === 1 ? new Promise(resolve => { resolveLate = resolve; }) : Promise.resolve('valid-token') };
  const request = createPortalRequester('', async () => { fetched++; return goodResponse(['ready']); });
  await assert.rejects(request('/admin/users', user, { timeout: 15 }), { code: 'AUTHENTICATION_TIMEOUT' });
  assert.deepEqual(await request('/admin/users', user), ['ready']);
  resolveLate('late-token'); await pause(0);
  assert.equal(fetched, 1);
});

test('a stalled network request is bounded even if the transport ignores abort', async () => {
  const request = createPortalRequester('', () => new Promise(() => {}));
  await assert.rejects(request('/admin/users', { getIdToken: async () => 'token' }, { timeout: 15 }), { code: 'REQUEST_TIMEOUT' });
});

test('the deadline includes response-body reading', async () => {
  const request = createPortalRequester('', async () => ({ ok: true, json: () => new Promise(() => {}) }));
  await assert.rejects(request('/admin/users', { getIdToken: async () => 'token' }, { timeout: 15 }), { code: 'REQUEST_TIMEOUT' });
});

test('backend permission errors retain their status and code', async () => {
  const request = createPortalRequester('', async () => ({ ok: false, status: 403,
    json: async () => ({ detail: { error_code: 'ADMIN_ACCESS_REQUIRED', message: 'System administrator access is required.' } }) }));
  await assert.rejects(request('/admin/users', { getIdToken: async () => 'token' }),
    error => error.status === 403 && error.code === 'ADMIN_ACCESS_REQUIRED');
});

test('token failures are recoverable and an absent token is never sent', async () => {
  let fetched = false;
  const request = createPortalRequester('', async () => { fetched = true; return goodResponse([]); });
  await assert.rejects(request('/admin/users', { getIdToken: async () => { throw new Error('refresh failed'); } }), { code: 'AUTHENTICATION_REQUIRED' });
  await assert.rejects(request('/admin/users', { getIdToken: async () => null }), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(fetched, false);
});
