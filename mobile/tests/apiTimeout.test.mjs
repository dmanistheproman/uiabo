import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';

// Real HTTP headers/body delivery exercises the production fetch adapter.
// Only Expo's native File binding and the long application timer are replaced.
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'expo-file-system') return {
    shortCircuit: true, url: 'data:text/javascript,export class File extends Blob {}',
  };
  return next(specifier, context);
} });

async function bodyDeadline({ kind = 'json', status = 200, stall = true }) {
  const original = {
    fetch: globalThis.fetch, setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout, url: process.env.EXPO_PUBLIC_API_URL,
  };
  let serverResponse;
  let signal;
  let notifyBody;
  const bodyStarted = new Promise(resolve => { notifyBody = resolve; });
  const timers = [];
  const server = createServer((_request, response) => {
    serverResponse = response;
    response.writeHead(status, { 'Content-Type': kind === 'json' ? 'application/json' : 'image/png' });
    response.flushHeaders();
    if (!stall) response.end('{"result_id":"local-fixture"}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const timeoutMs = kind === 'json' ? 240000 : 45000;
  process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}`;
  const api = await import(`../src/services/api.js?deadline=${server.address().port}`);
  globalThis.setTimeout = (fn, ms, ...args) => {
    if (ms !== timeoutMs) return original.setTimeout(fn, ms, ...args);
    const timer = { fire: () => fn(...args), cleared: false };
    timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = timer => {
    if (timers.includes(timer)) timer.cleared = true;
    else original.clearTimeout(timer);
  };
  globalThis.fetch = async (url, options) => {
    signal = options.signal;
    const response = await original.fetch(url, options);
    const method = kind === 'blob' && response.ok ? 'blob' : 'json';
    const read = response[method].bind(response);
    response[method] = () => { notifyBody(); return read(); };
    return response;
  };
  let outcome = 'pending';
  let message = '';
  let result;
  let watchdog;
  let settled;
  try {
    const user = { getIdToken: async () => 'synthetic-test-token' };
    const request = kind === 'json'
      ? api.checkText(user, 'Local timeout regression', 'local-key')
      : api.savedImageSource(user, 'local-result');
    settled = request.then(value => { outcome = 'fulfilled'; result = value; }, error => {
      outcome = 'rejected'; message = error.message;
    });
    await Promise.race([bodyStarted, new Promise((_, reject) => {
      watchdog = original.setTimeout(() => reject(Error('Body reader did not start')), 3000);
    })]);
    original.clearTimeout(watchdog);
    assert.equal(timers.length, 1);
    if (stall) {
      assert.equal(timers[0].cleared, false, 'deadline must remain active after headers');
      timers[0].fire();
      await Promise.race([settled, new Promise((_, reject) => {
        watchdog = original.setTimeout(() => reject(Error('Aborted body did not settle')), 1000);
      })]);
      original.clearTimeout(watchdog);
      assert.equal(signal.aborted, true);
      assert.equal(outcome, 'rejected');
      assert.match(message, kind === 'blob' ? /Loading the saved image took too long/ : /Open Results before retrying/);
    } else {
      await settled;
      assert.equal(outcome, 'fulfilled');
      assert.equal(result.result_id, 'local-fixture');
      assert.equal(signal.aborted, false);
    }
    assert.equal(timers[0].cleared, true, 'always release the timer after settlement');
  } finally {
    original.clearTimeout(watchdog);
    if (serverResponse && !serverResponse.destroyed) serverResponse.end('{}');
    if (settled) await settled;
    globalThis.fetch = original.fetch;
    globalThis.setTimeout = original.setTimeout;
    globalThis.clearTimeout = original.clearTimeout;
    if (original.url === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = original.url;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

test('REL-007 / A11Y-010 successful headers cannot disable the JSON body deadline', () => bodyDeadline({}));
test('an error response body is bounded by the same deadline', () => bodyDeadline({ status: 503 }));
test('private image body downloads retain their existing deadline', () => bodyDeadline({ kind: 'blob' }));
test('a complete JSON response succeeds and releases its deadline', () => bodyDeadline({ stall: false }));
