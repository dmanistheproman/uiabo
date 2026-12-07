import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'expo-file-system') return { shortCircuit: true, url: 'data:text/javascript,export class File extends Blob {}' };
  return next(specifier, context);
} });
const api = await import('../src/services/api.js');
const original = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout };
const user = { getIdToken: async () => 'local-fixture-token' };
const account = { uid: 'fixture', allowance: { remaining_submissions: 1 } };
let calls;
test.beforeEach(() => {
  calls = 0;
  globalThis.setTimeout = (fn, ms, ...args) => original.setTimeout(fn, ms === 1000 ? 0 : ms, ...args);
});
test.afterEach(() => Object.assign(globalThis, original));

test('account read recovers from a temporary backend failure', async () => {
  globalThis.fetch = async () => ++calls === 1
    ? new Response('{}', { status: 503 }) : Response.json(account);
  assert.deepEqual(await api.getProfile(user), account);
  assert.equal(calls, 2);
});

test('account read recovers after its first request deadline expires', async () => {
  const deadlines = [];
  globalThis.setTimeout = (fn, ms, ...args) => {
    deadlines.push(ms);
    return original.setTimeout(fn, ms === 45000 ? 10 : 0, ...args);
  };
  globalThis.fetch = async (_url, { signal }) => {
    if (++calls === 2) return Response.json(account);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
  };
  assert.deepEqual(await api.getProfile(user), account);
  assert.equal(calls, 2);
  assert.deepEqual(deadlines, [45000, 1000, 45000]);
});

test('account recovery stops after two attempts when offline', async () => {
  globalThis.fetch = async () => { calls++; throw new TypeError('Offline'); };
  await assert.rejects(api.getProfile(user), /Cannot reach UIABO/);
  assert.equal(calls, 2);
});

for (const status of [401, 403, 404]) test(`account ${status} rejection is not retried`, async () => {
  globalThis.fetch = async () => { calls++; return new Response('{}', { status }); };
  await assert.rejects(api.getProfile(user), error => error.status === status);
  assert.equal(calls, 1);
});

test('no retry is sent if the user signs out during the backoff', async () => {
  let active = true;
  globalThis.fetch = async () => { calls++; return new Response('{}', { status: 503 }); };
  globalThis.setTimeout = (fn, ms, ...args) => {
    if (ms === 1000) active = false;
    return original.setTimeout(fn, ms === 1000 ? 0 : ms, ...args);
  };
  await assert.rejects(api.getProfile(user, { shouldContinue: () => active }));
  assert.equal(calls, 1);
});

test('profile writes and paid analyses are never automatically replayed', async () => {
  globalThis.fetch = async () => { calls++; throw new TypeError('Connection dropped'); };
  await assert.rejects(api.ensureProfile(user, 'Name'));
  assert.equal(calls, 1);
  await assert.rejects(api.checkText(user, 'A claim', 'fixture-key'));
  assert.equal(calls, 2);
  await assert.rejects(api.completeDemoPayment(user));
  assert.equal(calls, 3);
});
