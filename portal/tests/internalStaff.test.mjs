import test from 'node:test';
import assert from 'node:assert/strict';
import { isInternalStaffEmail, internalStaffUser, separateAccounts } from '../src/utils/internalStaff.js';

test('only the exact internal domain uses the database password flow', () => {
  assert.equal(isInternalStaffEmail(' Member@UIABO.AI '), true);
  for (const value of ['member@uiabo.ai.evil.example', 'member@example.org', '', null]) assert.equal(isInternalStaffEmail(value), false);
});

test('internal staff identity preserves password-change state without claiming email verification', async () => {
  const user = internalStaffUser({uid:'staff-1',email:'member@uiabo.ai',name:'Member',profile:{password_change_required:true}}, () => 'opaque-session');
  assert.equal(user.isInternalStaff, true);
  assert.equal(user.emailVerified, false);
  assert.equal(user.passwordChangeRequired, true);
  assert.equal(await user.getIdToken(), 'opaque-session');
});

test('staff and app tables remain disjoint including legacy profiles', () => {
  const accounts = [
    {uid:'a',account_type:'app',role:'premium',operational_roles:['system_admin']},
    {uid:'b',account_type:'staff',role:'staff'},
    {uid:'c',role:'data_engineer'},
    {uid:'d',role:'free'},
  ];
  const groups = separateAccounts(accounts);
  assert.deepEqual(groups.staff.map(x=>x.uid), ['b','c']);
  assert.deepEqual(groups.app.map(x=>x.uid), ['a','d']);
});
