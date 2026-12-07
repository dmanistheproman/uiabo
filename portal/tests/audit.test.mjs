import test from 'node:test';
import assert from 'node:assert/strict';
import { auditDateRange, auditPersonName } from '../src/utils/audit.js';

test('audit windows use absolute UTC dates and do not change as pages advance', () => {
  const now = new Date('2026-11-02T12:00:00+08:00');
  const range = auditDateRange(7, now);
  assert.deepEqual(range, { from_time: '2026-10-26T04:00:00.000Z', to_time: '2026-11-02T04:00:00.000Z' });
  assert.throws(() => auditDateRange(365, now));
});

test('viewing audit history has no affected account, but a missing named target remains identifiable as unavailable', () => {
  assert.equal(auditPersonName({method:'GET',action:'view_audit',outcome:'succeeded'},'target'),'Not applicable');
  assert.equal(auditPersonName({method:'GET',action:'view_accounts',target_mask:'existing-mask'},'target'),'Account no longer available');
  assert.equal(auditPersonName({method:'PATCH',action:'change_roles'},'target'),'Not identified');
  assert.equal(auditPersonName({target_name:'Staff member'},'target'),'Staff member');
});

test('an unfinished event has an actor not yet recorded; completed unidentified access is not relabelled', () => {
  assert.equal(auditPersonName({outcome:'started'},'actor'),'Not yet recorded');
  assert.equal(auditPersonName({outcome:'denied'},'actor'),'Not identified');
});
