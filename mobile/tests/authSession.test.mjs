import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { normaliseProfileName } from '../src/auth/profileName.js';

// Execute the actual provider with a small hook driver. Firebase and the API
// are controlled promises; no account, credential or network access is used.
const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const jsx = require.resolve('@babel/plugin-transform-react-jsx');
let driver;
const react = {
  createContext: () => ({ Provider: 'Provider' }),
  createElement: (type, props) => ({ type, props }),
  useState(initial) {
    const slot = driver.index++;
    if (!(slot in driver.slots)) driver.slots[slot] = initial;
    const owner = driver;
    return [owner.slots[slot], value => { owner.slots[slot] = typeof value === 'function' ? value(owner.slots[slot]) : value; }];
  },
  useRef(initial) {
    const slot = driver.index++;
    return driver.slots[slot] ||= { current: initial };
  },
  useEffect(effect) {
    const slot = driver.index++;
    if (!(slot in driver.slots)) { driver.slots[slot] = true; driver.effects.push(effect); }
  },
};
globalThis.authSessionFixture = { react };
const data = source => 'data:text/javascript,' + encodeURIComponent(source);
const authURL = new URL('../src/auth/AuthContext.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === authURL) {
      if (specifier === 'react') return { shortCircuit: true, url: data('export default globalThis.authSessionFixture.react;') };
      if (specifier === 'firebase/auth') return { shortCircuit: true, url: data(`
        export const ${['createUserWithEmailAndPassword', 'reauthenticateWithCredential', 'reload', 'sendEmailVerification', 'sendPasswordResetEmail', 'signInWithEmailAndPassword', 'signOut', 'updateProfile', 'onAuthStateChanged'].map(name => `${name}=(...args)=>globalThis.authSessionFixture.firebase.${name}(...args)`).join(',')};
        export const EmailAuthProvider={credential:(email,password)=>({email,password})};`) };
      if (specifier === '../config/firebase') return { shortCircuit: true, url: data('export const getFirebaseAuth=()=>globalThis.authSessionFixture.auth;') };
      if (specifier === '../services/api') return { shortCircuit: true, url: data(`export const ${['ensureProfile', 'getProfile', 'completeDemoPayment'].map(name => `${name}=(...args)=>globalThis.authSessionFixture.api.${name}(...args)`).join(',')};`) };
      if (specifier === './profileName') return next('./profileName.js', context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === authURL) return { shortCircuit: true, format: 'module', source: babel.transformSync(fs.readFileSync(fileURLToPath(url), 'utf8'), { babelrc: false, configFile: false, plugins: [[jsx, { runtime: 'classic' }]] }).code };
    return next(url, context);
  },
});
const { AuthProvider } = await import(authURL);
const user = (uid = 'A') => ({ uid, displayName: 'Previous name', email: `${uid}@example.test`, emailVerified: true });
const profile = (u, name = u.displayName) => ({ uid: u.uid, name, email: u.email, email_verified: true, account_status: 'active', role: 'free', allowance: { remaining_submissions: 1 } });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
let fixture;
function render() { driver.index = 0; return AuthProvider({ children: null }).props.value; }
function startSession(u) {
  fixture.auth.currentUser = u;
  const promise = fixture.listener(u);
  render();
  return promise;
}
async function emit(u) { await startSession(u); return render(); }
test.beforeEach(() => {
  driver = { index: 0, slots: [], effects: [] };
  fixture = globalThis.authSessionFixture = {
    react, auth: { currentUser: null }, calls: [], db: new Map(), listener: null,
    firebase: {
      onAuthStateChanged: (_auth, callback) => { fixture.listener = callback; return () => {}; },
      updateProfile: async (u, patch) => { fixture.calls.push(['firebase-name', u.uid, patch.displayName]); Object.assign(u, patch); },
      signOut: async () => { await emit(null); },
      reload: async () => {},
      sendEmailVerification: async () => {},
      reauthenticateWithCredential: async () => {},
      createUserWithEmailAndPassword: async () => {
        fixture.calls.push(['create-user']);
        const u = { ...user(), emailVerified: false };
        await emit(u);
        return { user: u };
      },
    },
    api: {
      getProfile: async u => fixture.db.get(u.uid),
      ensureProfile: async (u, name) => { fixture.calls.push(['backend-name', u.uid, name]); const p = profile(u, normaliseProfileName(name)); fixture.db.set(u.uid, p); return p; },
      completeDemoPayment: async u => ({ profile: { ...profile(u), role: 'premium' } }),
    },
  };
  render();
  driver.cleanups = driver.effects.map(effect => effect());
});
test.afterEach(() => { driver.cleanups.forEach(cleanup => cleanup?.()); });

test('names use backend whitespace and Unicode character semantics', () => {
  assert.equal(normaliseProfileName(' \tAda\u0085\u001c  Lovelace\n'), 'Ada Lovelace');
  for (const name of ['A', 'A'.repeat(80), '😀'.repeat(80)]) assert.equal(normaliseProfileName(name), name);
  for (const name of ['', '\u001f \n']) assert.throws(() => normaliseProfileName(name), /Enter your name/);
  for (const name of ['A'.repeat(81), '😀'.repeat(81)]) assert.throws(() => normaliseProfileName(name), /80 characters/);
});

test('rejected names cannot mutate either profile or create a Firebase account', async () => {
  const u = user();
  const state = await emit(u);
  fixture.calls = [];
  await assert.rejects(state.saveName('A'.repeat(81)), /80 characters/);
  await assert.rejects(state.register({ name: 'A'.repeat(81), email: u.email, password: 'fixture' }), /80 characters/);
  assert.deepEqual(fixture.calls, []);
  assert.equal(u.displayName, 'Previous name');
  assert.equal(render().profile.name, 'Previous name');
});

test('accepted names persist identically, and a rejected boundary leaves the previous name', async () => {
  const u = user();
  let state = await emit(u);
  for (const name of ['A', 'A'.repeat(80), '😀'.repeat(80), '  Ada\tLovelace  ']) {
    await state.saveName(name);
    state = render();
    assert.equal(state.profile.name, normaliseProfileName(name));
    assert.equal(u.displayName, state.profile.name);
  }
  await assert.rejects(state.saveName('A'.repeat(81)), /80 characters/);
  assert.equal(u.displayName, 'Ada Lovelace');
  assert.equal(fixture.db.get('A').name, 'Ada Lovelace');
});

test('backend rejection leaves Firebase untouched', async () => {
  const u = user();
  const state = await emit(u);
  fixture.api.ensureProfile = async () => { throw new Error('Service unavailable'); };
  await assert.rejects(state.saveName('New name'), /Service unavailable/);
  assert.equal(u.displayName, 'Previous name');
  assert.equal(render().profile.name, 'Previous name');
});

test('partial name saves disclose acceptance and recover from backend without rollback on sign-in', async () => {
  const u = user();
  const state = await emit(u);
  const original = fixture.firebase.updateProfile;
  fixture.firebase.updateProfile = async () => { throw new Error('Offline'); };
  await assert.rejects(state.saveName('Accepted name'), /name was saved.*retry/);
  assert.equal(render().profile.name, 'Accepted name');
  assert.equal(u.displayName, 'Previous name');
  await emit(null);
  fixture.firebase.updateProfile = original;
  const returning = user('A');
  const returned = await emit(returning);
  assert.equal(returned.profile.name, 'Accepted name');
  assert.equal(returning.displayName, 'Accepted name');
  assert.equal(fixture.db.get('A').name, 'Accepted name');
});

for (const route of ['B', 'A']) test(`late profile refresh cannot overwrite a newer ${route === 'A' ? 'same-account' : 'other-account'} session`, async () => {
  const stateA = await emit(user('A'));
  const response = deferred();
  fixture.api.getProfile = u => u.uid === 'A' ? response.promise : Promise.resolve(fixture.db.get(u.uid));
  const pending = stateA.refreshProfile();
  fixture.api.getProfile = async u => fixture.db.get(u.uid);
  await emit(null);
  const stateNew = await emit(user(route));
  response.resolve(profile(user('A'), 'Old response'));
  assert.equal(await pending, null);
  assert.equal(render().profile.name, stateNew.profile.name);
  assert.equal(render().profile.uid, route);
  await stateA.logout();
  stateA.markDeletionRequested('Old deletion');
  assert.equal(render().firebaseUser.uid, route);
  assert.equal(render().deletionPending, false);
});

test('a delayed verification cannot use the next account or open its protected screen', async () => {
  const unverified = { ...user('A'), emailVerified: false };
  const stateA = await emit(unverified);
  const response = deferred();
  fixture.firebase.reload = () => response.promise;
  const pending = stateA.checkVerification();
  await emit(user('B'));
  response.resolve();
  assert.equal(await pending, false);
  assert.equal(render().firebaseUser.uid, 'B');
  assert.equal(render().profile.uid, 'B');
});

for (const operation of ['saveName', 'upgradeWithDemoPayment']) test(`late ${operation} cannot update another session`, async () => {
  const stateA = await emit(user('A'));
  const response = deferred();
  const ensure = fixture.api.ensureProfile;
  if (operation === 'saveName') fixture.api.ensureProfile = (u, name) => u.uid === 'A' ? response.promise : ensure(u, name);
  else fixture.api.completeDemoPayment = () => response.promise;
  const pending = stateA[operation]('New name');
  fixture.db.set('B', profile(user('B')));
  await emit(user('B'));
  response.resolve(operation === 'saveName' ? profile(user('A'), 'New name') : { profile: { ...profile(user('A')), role: 'premium' } });
  assert.equal(await pending, null);
  assert.equal(render().profile.uid, 'B');
  assert.equal(render().profile.role, 'free');
});

test('a stale read cannot roll back an accepted name in the same session', async () => {
  const state = await emit(user());
  const response = deferred();
  fixture.api.getProfile = () => response.promise;
  const pending = state.refreshProfile();
  await state.saveName('Accepted name');
  response.resolve(profile(user(), 'Previous name'));
  assert.equal(await pending, null);
  assert.equal(render().profile.name, 'Accepted name');
  assert.equal(fixture.auth.currentUser.displayName, 'Accepted name');
});

test('a delayed registration cannot publish its account or continue writes after switching', async () => {
  const state = render();
  const response = deferred();
  const ensure = fixture.api.ensureProfile;
  const requestStarted = deferred();
  fixture.api.ensureProfile = (u, name) => {
    if (u.uid !== 'A') return ensure(u, name);
    requestStarted.resolve();
    return response.promise;
  };
  const pending = state.register({ name: 'New name', email: 'A@example.test', password: 'fixture' });
  await requestStarted.promise;
  fixture.db.set('B', profile(user('B')));
  await emit(user('B'));
  response.resolve(profile(user('A'), 'New name'));
  await pending;
  assert.equal(render().firebaseUser.uid, 'B');
  assert.equal(render().profile.uid, 'B');
  assert.equal(fixture.calls.some(([name]) => name === 'firebase-name'), false);
});
