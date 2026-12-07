export const STAFF_SESSION_KEY = 'uiabo.staffSession';

export function isInternalStaffEmail(email) {
  return typeof email === 'string' && email.trim().toLowerCase().endsWith('@uiabo.ai');
}

export function internalStaffUser(profile, getToken) {
  return {
    uid: profile.uid, email: profile.email, displayName: profile.name,
    emailVerified: false, isInternalStaff: true,
    passwordChangeRequired: Boolean(profile.profile?.password_change_required),
    getIdToken: async () => getToken(),
  };
}

export function separateAccounts(accounts) {
  const isStaff = user => (user.account_type || (['staff', 'data_engineer', 'system_admin'].includes(user.role) ? 'staff' : 'app')) === 'staff';
  return { staff: accounts.filter(isStaff), app: accounts.filter(user => !isStaff(user)) };
}

export async function staffAuthRequest(path, body, token) {
  const base = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(`${base}/portal/auth/${path}`, {
      method: body === undefined ? 'GET' : 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.detail?.message || 'Staff sign-in is temporarily unavailable.');
      error.code = data?.detail?.error_code;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('The request timed out. Please try again.');
    throw error;
  } finally { clearTimeout(timeout); }
}
