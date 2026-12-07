import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAccountGroups } from '../src/services/accountSearch.js';

test('the available account table appears before the other search finishes', async () => {
  let finishApp;
  const updates = [];
  const loading = loadAccountGroups(kind => kind === 'staff'
    ? Promise.resolve([{ uid:'staff-1', account_type:'staff' }])
    : new Promise(resolve => { finishApp = resolve; }), (kind, result) => updates.push([kind,result]));
  await Promise.resolve(); await Promise.resolve();
  assert.equal(updates.length, 1);
  assert.equal(updates[0][0], 'staff');
  finishApp([{ uid:'app-1', account_type:'app' }]);
  await loading;
  assert.equal(updates.length, 2);
});

test('a failed search is retryable without discarding the successful account table', async () => {
  const updates = {};
  await loadAccountGroups(kind => kind === 'staff' ? Promise.reject(new Error('Please retry.'))
    : Promise.resolve([{uid:'app-1',account_type:'app'}]), (kind,result) => { updates[kind]=result; });
  assert.match(updates.staff.error.message,/retry/);
  assert.deepEqual(updates.app.accounts.map(x=>x.uid),['app-1']);
  assert.equal(updates.app.error,null);
});
