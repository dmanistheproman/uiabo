import React from 'react';
import {
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';

import { initFirebaseAuth } from '../config/firebase';
import { ensureProfile, getProfile } from '../services/api';
import { isPortalRole, storedPortalChoice } from '../utils/portalAccess';
import { STAFF_SESSION_KEY, isInternalStaffEmail, internalStaffUser, staffAuthRequest } from '../utils/internalStaff';

const AuthContext = React.createContext(null);

function friendlyAuthError(error) {
  const messages = {
    'auth/invalid-credential': 'The email or password is incorrect.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
    'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
    'auth/user-disabled': 'This account is unavailable.',
    'auth/user-not-found': 'The email or password is incorrect.',
    'auth/weak-password': 'Use a password with at least 8 characters.',
    'auth/email-already-in-use': 'This email already has an account. Use your staff login, or a different email from your UIABO app account.',
  };
  return new Error(messages[error?.code] || error?.message || 'Something went wrong. Please try again.');
}

function suggestedName(user) {
  return user.displayName || user.email?.split('@')[0] || 'UIABO operator';
}

async function syncPortalProfile(user) {
  let name = suggestedName(user);
  if (user.emailVerified) {
    try { name = (await getProfile(user)).name; }
    catch (error) { if (error.code !== 'PROFILE_NOT_FOUND') throw error; }
  }
  return ensureProfile(user, name);
}

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = React.useState(null);
  const [initialising, setInitialising] = React.useState(true);
  const [authRevision, setAuthRevision] = React.useState(0);
  const [configurationError, setConfigurationError] = React.useState('');
  const [accountSetupBusy, setAccountSetupBusy] = React.useState(false);
  const [registrationNotice, setRegistrationNotice] = React.useState('');
  const [sessionNotice, setSessionNotice] = React.useState('');
  const authRef = React.useRef(null);
  const internalToken = React.useRef(null);
  const [portalRole, setPortalRole] = React.useState(() => {
    try { return storedPortalChoice(window.sessionStorage); } catch { return 'data_engineer'; }
  });

  function selectPortal(role) {
    if (!isPortalRole(role)) throw new Error('Choose a portal to continue.');
    setPortalRole(role);
    try { window.sessionStorage.setItem('uiabo.portalChoice', role); } catch { /* In-memory choice still works. */ }
  }

  function acceptStaffSession(data) {
    internalToken.current = data.token || internalToken.current;
    try { window.sessionStorage.setItem(STAFF_SESSION_KEY, internalToken.current); } catch { /* Session remains in memory. */ }
    const user = internalStaffUser(data.profile, () => internalToken.current);
    setFirebaseUser(user);
    setAuthRevision(value => value + 1);
    return user;
  }

  function clearStaffSession() {
    internalToken.current = null;
    try { window.sessionStorage.removeItem(STAFF_SESSION_KEY); } catch { /* Already cleared in memory. */ }
  }

  React.useEffect(() => {
    let unsubscribe = () => {};
    let active = true;
    try { internalToken.current = window.sessionStorage.getItem(STAFF_SESSION_KEY); } catch { /* No saved session. */ }
    try {
      const auth = initFirebaseAuth();
      authRef.current = auth;
      unsubscribe = onAuthStateChanged(auth, (user) => {
        if (!internalToken.current && active) {
          setFirebaseUser(user);
          setInitialising(false);
        }
      });
    } catch (error) {
      setConfigurationError(error.message);
      setInitialising(false);
    }
    if (internalToken.current) {
      staffAuthRequest('session', undefined, internalToken.current)
        .then(data => { if (active) acceptStaffSession(data); })
        .catch(() => { if (active) { clearStaffSession(); setFirebaseUser(authRef.current?.currentUser || null); } })
        .finally(() => { if (active) setInitialising(false); });
    }
    return () => { active = false; unsubscribe(); };
  }, []);

  async function login(email, password, selectedRole) {
    selectPortal(selectedRole);
    setSessionNotice('');
    setAccountSetupBusy(true);
    try {
      if (isInternalStaffEmail(email)) {
        const data = await staffAuthRequest('login', { email: email.trim().toLowerCase(), password });
        acceptStaffSession(data);
        return;
      }
      const credential = await signInWithEmailAndPassword(authRef.current, email.trim(), password);
      await syncPortalProfile(credential.user);
    } catch (error) {
      if (error.code === 'APP_ACCOUNT_ONLY') {
        setSessionNotice(error.message);
        await signOut(authRef.current);
      }
      throw friendlyAuthError(error);
    } finally {
      setAccountSetupBusy(false);
    }
  }

  async function resetPassword(email) {
    if (isInternalStaffEmail(email)) throw new Error('Ask your System Admin for a new temporary password. This staff address has no email inbox.');
    try {
      await sendPasswordResetEmail(authRef.current, email.trim());
    } catch (error) {
      // A neutral response prevents account-email discovery (UC-38).
      if (error?.code !== 'auth/user-not-found') throw friendlyAuthError(error);
    }
  }

  async function resendVerification() {
    try {
      await sendEmailVerification(authRef.current.currentUser);
    } catch (error) {
      throw friendlyAuthError(error);
    }
  }

  async function checkVerification() {
    try {
      await reload(authRef.current.currentUser);
      const verified = authRef.current.currentUser.emailVerified;
      if (verified) {
        // Firebase reload mutates the same User object; force the gate to rerender.
        await authRef.current.currentUser.getIdToken(true);
        await syncPortalProfile(authRef.current.currentUser);
        setFirebaseUser(authRef.current.currentUser);
        setAuthRevision(value => value + 1);
      }
      return verified;
    } catch (error) {
      throw friendlyAuthError(error);
    }
  }

  async function refreshProfile() {
    return getProfile(firebaseUser);
  }

  async function saveName(name) {
    const user = firebaseUser;
    if (!user.isInternalStaff) await updateProfile(user, { displayName: name.trim() });
    return ensureProfile(user, name.trim());
  }

  async function logout() {
    try {
      if (internalToken.current) await staffAuthRequest('logout', {}, internalToken.current);
    } catch { /* Clear this browser session even when the server is unavailable. */
    } finally {
      clearStaffSession(); setFirebaseUser(null);
      if (authRef.current) await signOut(authRef.current);
    }
  }

  async function changeStaffPassword(currentPassword, newPassword) {
    const data = await staffAuthRequest('password', { current_password: currentPassword, new_password: newPassword }, internalToken.current);
    acceptStaffSession(data);
    return data.profile;
  }

  return (
    <AuthContext.Provider
      value={{
        checkVerification,
        authRevision,
        configurationError,
        firebaseUser,
        initialising,
        login,
        changeStaffPassword,
        accountSetupBusy,
        registrationNotice,
        sessionNotice,
        portalRole,
        selectPortal,
        logout,
        refreshProfile,
        resendVerification,
        resetPassword,
        saveName,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = React.useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
