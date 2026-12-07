export const AUDIT_ACTIONS = {
  provision_account: 'Provision staff access', change_roles: 'Change portal permissions',
  reset_staff_password: 'Reset staff temporary password', staff_sign_in: 'Staff password sign-in',
  staff_password_change: 'Change staff password', staff_sign_out: 'Staff sign-out',
  convert_staff_to_app: 'Convert former staff to app account',
  change_status: 'Suspend / restore account', review_feedback: 'Review feedback',
  investigate_report: 'Investigate result report', monitor_pipeline: 'Pipeline monitoring',
  portal_login: 'Check portal access', view_audit: 'View audit history',
  view_accounts: 'View accounts', view_feedback: 'View feedback', other: 'Other action',
};

export function auditPersonName(event, prefix) {
  if (event[`${prefix}_name`]) return event[`${prefix}_name`];
  if (event[`${prefix}_mask`]) return 'Account no longer available';
  const noAccountTarget = event.method === 'GET' && ['view_audit', 'view_accounts', 'view_feedback', 'monitor_pipeline', 'portal_login'].includes(event.action);
  if (prefix === 'target' && noAccountTarget) return 'Not applicable';
  if (prefix === 'actor' && event.outcome === 'started') return 'Not yet recorded';
  return 'Not identified';
}

export function auditDateRange(days, now = new Date()) {
  if (![1, 7, 30].includes(days)) throw new Error('Choose a supported date range.');
  return { from_time: new Date(now.getTime() - days * 86400000).toISOString(), to_time: now.toISOString() };
}
