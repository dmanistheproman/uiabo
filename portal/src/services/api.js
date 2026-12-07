import { createPortalRequester } from './request.js';

const API_URL = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '');
const request = createPortalRequester(API_URL);

function qs(params) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, value);
  });
  const text = query.toString();
  return text ? `?${text}` : '';
}

export function ensureProfile(user, name) {
  return request('/portal/me', user, { body: JSON.stringify({ name }), method: 'PUT' });
}

export function getProfile(user) {
  return request('/portal/me', user);
}

export function getPortalSession(user, portalRole) {
  return request(`/portal/session${qs({ portal_role: portalRole })}`, user);
}

export const getReportSummary = (user, params) =>
  request(`/portal/reports/summary${qs(params)}`, user);

export const listReports = (user, params) =>
  request(`/portal/reports${qs(params)}`, user);

export const getReport = (user, reportId) =>
  request(`/portal/reports/${encodeURIComponent(reportId)}`, user);

export const getReportImage = (user, reportId) =>
  request(`/portal/reports/${encodeURIComponent(reportId)}/image`, user, { responseType: 'blob' });

export const updateReport = (user, reportId, body) =>
  request(`/portal/reports/${encodeURIComponent(reportId)}`, user, {
    method: 'PATCH', body: JSON.stringify(body),
  });

export const listRuns = (user, params) =>
  request(`/portal/runs${qs(params)}`, user);

export const getRunSummary = (user, params) =>
  request(`/portal/runs/summary${qs(params)}`, user);

export const getRun = (user, runId) =>
  request(`/portal/runs/${encodeURIComponent(runId)}`, user);

export const listIngestionRuns = (user, params) =>
  request(`/portal/ingestion-runs${qs(params)}`, user);

export const getIngestionRun = (user, runId) =>
  request(`/portal/ingestion-runs/${encodeURIComponent(runId)}`, user);

export const triggerIngestionJob = (user, job) =>
  request(`/portal/ingestion-jobs/${encodeURIComponent(job)}/run`, user, { method: 'POST' });

export const addFollowUp = (user, runId, note) =>
  request(`/portal/ingestion-runs/${encodeURIComponent(runId)}/follow-up`, user, {
    method: 'POST', body: JSON.stringify({ note }),
  });

export const searchUsers = (user, params) =>
  request(`/admin/users${qs(params)}`, user);

export const provisionAccount = (user, email, operational_roles, reason) =>
  request('/admin/provision', user, { method: 'POST', body: JSON.stringify({ email, operational_roles, reason }) });

export const createStaffAccount = (user, details) =>
  request('/admin/staff', user, { method: 'POST', body: JSON.stringify(details) });

export const resetStaffPassword = (user, uid) =>
  request(`/admin/staff/${encodeURIComponent(uid)}/temporary-password`, user, { method: 'POST' });

export const convertStaffToApp = (user, uid, reason) =>
  request(`/admin/users/${encodeURIComponent(uid)}/convert-to-app`, user, {
    method: 'POST', body: JSON.stringify({ confirm_conversion: true, reason }),
  });

export const updatePortalRoles = (user, uid, operational_roles, expected_roles, reason) =>
  request(`/admin/users/${encodeURIComponent(uid)}/roles`, user, {
    method: 'PATCH', body: JSON.stringify({ operational_roles, expected_roles, reason }),
  });

export const listAuditHistory = (user, params) => request(`/admin/audit${qs(params)}`, user);

export const getUser = (user, uid) =>
  request(`/admin/users/${encodeURIComponent(uid)}`, user);

export const updateUserStatus = (user, uid, account_status, reason = "") =>
  request(`/admin/users/${encodeURIComponent(uid)}/status`, user, {
    method: 'PATCH', body: JSON.stringify({ account_status, reason }),
  });

export const listFeedback = (user, params) =>
  request(`/admin/feedback${qs(params)}`, user);

export const getFeedback = (user, feedbackId) =>
  request(`/admin/feedback/${encodeURIComponent(feedbackId)}`, user);

export const reviewFeedback = (user, feedbackId) =>
  request(`/admin/feedback/${encodeURIComponent(feedbackId)}/review`, user, {
    method: 'PATCH', body: JSON.stringify({ status: 'reviewed' }),
  });
