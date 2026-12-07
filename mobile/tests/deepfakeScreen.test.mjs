import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

// Execute the real screen handler with controlled hooks/native bindings.
const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const jsx = require.resolve('@babel/plugin-transform-react-jsx');
let driver;
const react = {
  createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
  useState(initial) {
    const index = driver.index++;
    if (!(index in driver.slots)) driver.slots[index] = initial;
    return [driver.slots[index], value => { driver.slots[index] = value; }];
  },
  useRef(initial) { return driver.slots[driver.index++] ||= { current: initial }; },
  useEffect(effect) {
    const index = driver.index++;
    if (!(index in driver.slots)) { driver.slots[index] = true; driver.effects.push(effect); }
  },
};
const screenURL = new URL('../src/screens/Deepfake_AI_Check_Screen.js', import.meta.url).href;
globalThis.deepfakeFixture = { react };
const data = source => 'data:text/javascript,' + encodeURIComponent(source);
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === screenURL) {
      const modules = {
        react: 'export default globalThis.deepfakeFixture.react;',
        'react-native': `export const Alert={alert:(...args)=>globalThis.deepfakeFixture.alerts.push(args)};
          export const Image='Image',Text='Text',View='View',StyleSheet={create:value=>value};`,
        '../services/imagePicker': 'export const chooseImageFor=async()=>null;',
        '../auth/AuthContext': 'export const useAuth=()=>globalThis.deepfakeFixture.auth;',
        '../components/AppShell': "export const PageBody='PageBody', PageHeader='PageHeader';",
        '../components/Button': "export default 'Button';",
        '../components/FeatureExplanation': "export default 'FeatureExplanation';",
        '../services/api': 'export const checkDeepfakeAI_Image=(...args)=>globalThis.deepfakeFixture.upload(...args);',
        '../theme': 'export const colours={},typography={};',
      };
      if (specifier in modules) return { shortCircuit: true, url: data(modules[specifier]) };
      if (specifier === '../utils/inputFlows') return next('../utils/inputFlows.js', context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === screenURL) return { shortCircuit: true, format: 'module', source:
      babel.transformSync(fs.readFileSync(fileURLToPath(url), 'utf8'), {
        babelrc: false, configFile: false, plugins: [[jsx, { runtime: 'classic' }]],
      }).code };
    return next(url, context);
  },
});
const { default: Screen } = await import(screenURL);
const image = { uri: 'file:///test.png', mimeType: 'image/png', width: 100, height: 100 };
const selection = { canceled: false, assets: [image] };
const profile = remaining => ({ role: 'premium', allowance: { remaining_submissions: remaining } });
let fixture;
const render = () => { driver.index = 0; return Screen({ initialSelection: selection,
  setWorking: () => {}, onResult: result => fixture.results.push(result), onNavigate: () => {} }); };
function button(tree) {
  if (!tree || typeof tree !== 'object') return null;
  if (tree.type === 'Button' && tree.props.children[0] === 'Analyse image') return tree;
  return (tree.props?.children || []).flat(Infinity).map(button).find(Boolean);
}
test.beforeEach(() => {
  driver = { index: 0, slots: [], effects: [] };
  fixture = globalThis.deepfakeFixture = { react, alerts: [], uploads: [], results: [], refreshes: 0,
    auth: { firebaseUser: { uid: 'test-user' }, profile: profile(2),
      refreshProfile: async () => { fixture.refreshes++; return profile(2); } },
    upload: async (...args) => { fixture.uploads.push(args); return { result_id: 'test-result' }; },
  };
  render();
  driver.effects.forEach(effect => effect());
});

test('an image remains actionable when cached allowance is missing; refresh then submit', async () => {
  fixture.auth.profile = profile(undefined);
  const analyse = button(render());
  assert.equal(analyse.props.disabled, false);
  await analyse.props.onPress();
  assert.equal(fixture.refreshes, 2, 'refresh before submit and after completion');
  assert.equal(fixture.uploads.length, 1);
  assert.equal(fixture.results.length, 1);
});

test('a stale zero allowance can recover after a server refresh', async () => {
  fixture.auth.profile = profile(0);
  const analyse = button(render());
  assert.equal(analyse.props.disabled, false);
  await analyse.props.onPress();
  assert.equal(fixture.uploads.length, 1);
});

test('a confirmed exhausted allowance never uploads an image', async () => {
  fixture.auth.profile = profile(0);
  fixture.auth.refreshProfile = async () => profile(0);
  await button(render()).props.onPress();
  assert.equal(fixture.uploads.length, 0);
  assert.match(fixture.alerts[0][1], /used your allowance/);
  assert.equal(button(render()).props.disabled, false, 'the screen remains recoverable');
});

test('a failed allowance refresh explains the problem and releases the submission lock', async () => {
  fixture.auth.profile = profile(undefined);
  fixture.auth.refreshProfile = async () => { throw new Error('Allowance service unavailable'); };
  await button(render()).props.onPress();
  assert.equal(fixture.uploads.length, 0);
  assert.match(fixture.alerts[0][1], /Allowance service unavailable/);
  assert.equal(button(render()).props.disabled, false);
  fixture.auth.refreshProfile = async () => profile(1);
  await button(render()).props.onPress();
  assert.equal(fixture.uploads.length, 1);
});

test('a confirmed provider failure permits a fresh attempt with a new request key', async () => {
  fixture.upload = async (...args) => {
    fixture.uploads.push(args);
    if (fixture.uploads.length === 1) {
      const error = new Error('Service unavailable'); error.code = 'IMAGE_ANALYSIS_FAILED'; throw error;
    }
    return { result_id: 'test-result' };
  };
  await button(render()).props.onPress();
  await button(render()).props.onPress();
  assert.equal(fixture.uploads.length, 2);
  assert.notEqual(fixture.uploads[0][2], fixture.uploads[1][2]);
  assert.equal(fixture.results.length, 1);
});
