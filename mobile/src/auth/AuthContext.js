import React from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';

import { getFirebaseAuth } from '../config/firebase';
import { ensureProfile, getProfile, completeDemoPayment } from '../services/api';
import { normaliseProfileName } from './profileName';

const AuthContext = React.createContext(null);

function friendlyAuthError(error) {
  const messages = {
    'auth/email-already-in-use': 'This email already has an account. Sign in instead. If it was a staff account, ask a System Admin to convert it to an app account first, or register with a different email.',
    'auth/wrong-password': 'The password is incorrect. Please try again.',
    'auth/invalid-credential': 'The email or password is incorrect.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
    'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
    'auth/user-disabled': 'This account is unavailable.',
    'auth/weak-password': 'Use a password with at least 8 characters.',
  };
  return new Error(messages[error?.code] || error?.message || 'Something went wrong. Please try again.');
}

function suggestedName(user) {
  return user.displayName || user.email?.split('@')[0] || 'UIABO user';
}

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = React.useState(null);
  const [profile, setProfile] = React.useState(null);
  const [initialising, setInitialising] = React.useState(true);
  const [configurationError, setConfigurationError] = React.useState('');
  const authRef = React.useRef(null);
  const authGeneration = React.useRef(0);
  const mounted = React.useRef(false);
  const [sessionId, setSessionId] = React.useState(0);
  const profileRevision = React.useRef(0);
  const nameSyncQueue = React.useRef(null);
  const savingName = React.useRef(false);
  const deletionPendingRef = React.useRef(false);
  const [sessionNotice, setSessionNotice] = React.useState('');
  const [deletionPending, setDeletionPending] = React.useState(false);

  // Methods handed to a screen belong to that render's session. In particular,
  // an old analysis completion must not refresh or sign out a new account.
  const renderedSession = { user: firebaseUser, generation: sessionId };
  function isCurrent(session) {
    return mounted.current && session.generation === authGeneration.current
      && !!session.user && authRef.current?.currentUser?.uid === session.user.uid;
  }
  function commitProfile(session, account, revision = profileRevision.current) {
    if (!isCurrent(session) || deletionPendingRef.current || revision !== profileRevision.current) return false;
    if (account?.uid !== session.user.uid) return false;
    setProfile(account);
    return true;
  }
  function syncDisplayName(session, account, revision = profileRevision.current) {
    const previous = nameSyncQueue.current?.generation === session.generation
      ? nameSyncQueue.current.promise : Promise.resolve();
    const promise = previous.catch(() => {}).then(async () => {
      if (!isCurrent(session) || deletionPendingRef.current || revision !== profileRevision.current) return;
      if (session.user.displayName !== account.name) await updateProfile(session.user, { displayName: account.name });
    });
    nameSyncQueue.current = { generation: session.generation, promise };
    return promise;
  }
  async function loadProfile(session, initialise = false) {
    if (!isCurrent(session) || deletionPendingRef.current) return null;
    const revision = profileRevision.current;
    let account;
    try {
      account = await getProfile(session.user, {
        shouldContinue: () => isCurrent(session) && !deletionPendingRef.current
          && revision === profileRevision.current,
      });
    } catch (error) {
      if (error.code !== 'PROFILE_NOT_FOUND') throw error;
    }
    if (!isCurrent(session) || revision !== profileRevision.current) return null;
    // The backend owns an existing name. Never copy a stale Firebase name over
    // it at sign-in, including after a partially completed name save.
    // Login still refreshes verification and last-login metadata, using the
    // accepted backend name rather than an independently cached display name.
    if (initialise || !account || account.email_verified === false || account.account_status === 'pending_verification') {
      account = await ensureProfile(session.user, account?.name || normaliseProfileName(suggestedName(session.user)));
    }
    if (!commitProfile(session, account, revision)) return null;
    // A transient Firebase failure must not hide the accepted backend profile.
    // Refresh/sign-in retries the synchronization; Save name reports it below.
    await syncDisplayName(session, account, revision).catch(() => {});
    return isCurrent(session) ? account : null;
  }

  React.useEffect(() => {
    let unsubscribe = () => {};
    mounted.current = true;
    try {
      const auth = getFirebaseAuth();
      authRef.current = auth;
      unsubscribe = onAuthStateChanged(auth, async (user) => {
        const generation = ++authGeneration.current;
        const session = { user, generation };
        ++profileRevision.current;
        savingName.current = false;
        deletionPendingRef.current = false;
        setSessionId(generation);
        setInitialising(true);
        setDeletionPending(false);
        setFirebaseUser(user);
        setProfile(null);
        if (user?.emailVerified) {
          try {
            await loadProfile(session, true);
          } catch (error) {
            if (isCurrent(session) && error.code === "ACCOUNT_UNAVAILABLE") {
              setSessionNotice("This account is unavailable. If you requested deletion, cleanup may still be in progress.");
              await signOut(auth).catch(() => {});
            }
            if (isCurrent(session) && error.code === 'STAFF_ACCOUNT_ONLY') {
              setSessionNotice(error.message);
              await signOut(auth).catch(() => {});
            }
            // A retry button is shown after the app opens for service outages.
          }
        }
        if (mounted.current && generation === authGeneration.current) setInitialising(false);
      });
    } catch (error) {
      setConfigurationError(error.message);
      setInitialising(false);
    }
    return () => { mounted.current = false; ++authGeneration.current; unsubscribe(); };
  }, []);

  async function register({ email, name, password }) {
    const acceptedName = normaliseProfileName(name);
    if (!mounted.current || sessionId !== authGeneration.current) return;
    setDeletionPending(false); setSessionNotice('');
    try {
      const credential = await createUserWithEmailAndPassword(
        authRef.current,
        email.trim(),
        password,
      );
      const session = { user: credential.user, generation: authGeneration.current };
      if (!isCurrent(session) || authRef.current.currentUser !== credential.user) return;
      const account = await ensureProfile(credential.user, acceptedName);
      if (!isCurrent(session)) return;
      await updateProfile(credential.user, { displayName: account.name });
      if (!isCurrent(session)) return;
      await sendEmailVerification(credential.user);
      if (commitProfile(session, account)) setFirebaseUser(credential.user);
    } catch (error) {
      throw friendlyAuthError(error);
    }
  }

  async function login(email, password) {
    if (!mounted.current || sessionId !== authGeneration.current) return;
    setDeletionPending(false); setSessionNotice('');
    try {
      await signInWithEmailAndPassword(
        authRef.current,
        email.trim(),
        password,
      );
    } catch (error) {
      throw friendlyAuthError(error);
    }
  }

  async function resetPassword(email) {
    try {
      await sendPasswordResetEmail(authRef.current, email.trim());
    } catch (error) {
      // A neutral response prevents account-email discovery.
      if (error?.code !== 'auth/user-not-found') throw friendlyAuthError(error);
    }
  }

  async function resendVerification() {
    const session = renderedSession;
    if (!isCurrent(session)) return;
    try {
      await sendEmailVerification(session.user);
    } catch (error) {
      throw friendlyAuthError(error);
    }
  }

  async function checkVerification() {
    const session = renderedSession;
    if (!isCurrent(session)) return false;
    try {
      await reload(session.user);
      if (!isCurrent(session)) return false;
      const refreshed = authRef.current.currentUser;
      if (!refreshed.emailVerified) return false;
      const account = await loadProfile({ ...session, user: refreshed }, true);
      if (!isCurrent(session) || !account) return false;
      setFirebaseUser(refreshed);
      return true;
    } catch (error) {
      throw friendlyAuthError(error);
    }
  }

  async function refreshProfile() {
    return loadProfile(renderedSession);
  }

  async function upgradeWithDemoPayment() {
    const session = renderedSession;
    if (!isCurrent(session) || deletionPendingRef.current) return null;
    ++profileRevision.current;
    const receipt = await completeDemoPayment(session.user);
    if (!isCurrent(session)) return null;
    ++profileRevision.current;
    commitProfile(session, receipt.profile);
    return receipt;
  }

  async function saveName(name) {
    const acceptedName = normaliseProfileName(name);
    const session = renderedSession;
    if (!isCurrent(session) || deletionPendingRef.current) return null;
    if (savingName.current) throw new Error('Your name is already being saved. Please wait.');
    savingName.current = true;
    ++profileRevision.current;
    try {
      const account = await ensureProfile(session.user, acceptedName);
      if (!isCurrent(session)) return null;
      ++profileRevision.current;
      if (!commitProfile(session, account)) return null;
      try {
        await syncDisplayName(session, account);
      } catch (error) {
        if (isCurrent(session)) throw new Error('Your name was saved, but account synchronization could not finish. Tap Save name to retry.');
      }
      return isCurrent(session) ? account : null;
    } finally {
      if (isCurrent(session)) savingName.current = false;
    }
  }

  async function verifyPassword(password) {
    const session = renderedSession;
    const user = session.user;
    if (!isCurrent(session)) throw new Error('Please sign in again before deleting your account.');
    if (!user?.email) throw new Error('Please sign in again before deleting your account.');
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
      if (!isCurrent(session)) throw new Error('Your account changed. Please start again.');
    } catch (error) {
      throw friendlyAuthError(error);
    }
  }

  function markDeletionRequested(message) {
    if (!isCurrent(renderedSession)) return;
    deletionPendingRef.current = true;
    setSessionNotice(message);
    setDeletionPending(true);
    setProfile(null);
  }

  async function logout() {
    const session = renderedSession;
    if (!isCurrent(session)) return;
    await signOut(authRef.current);
    if (isCurrent(session)) setProfile(null);
  }

  return (
    <AuthContext.Provider
      value={{
        checkVerification,
        verifyPassword,
        markDeletionRequested,
        sessionNotice,
        sessionId,
        deletionPending,
        configurationError,
        firebaseUser,
        initialising,
        login,
        logout,
        profile,
        refreshProfile,
        upgradeWithDemoPayment,
        register,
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
