import React, { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorBox, Field } from '../components/ui';
import PortalChoice from '../components/PortalChoice';
import { PORTAL_ROLES } from '../utils/portalAccess';

export function LoginScreen() {
  const { login, resetPassword, portalRole, sessionNotice } = useAuth();
  const [selectedPortal, setSelectedPortal] = useState(portalRole);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(null); setNotice('');
    try { await login(email, password, selectedPortal); }
    catch (caught) { setError(caught); }
    finally { setBusy(false); }
  }
  async function reset() {
    if (!email.trim()) { setError(new Error('Enter your staff login first.')); return; }
    setBusy(true); setError(null); setNotice('');
    try { await resetPassword(email); setNotice('If the account is registered, a password-reset link has been sent.'); }
    catch (caught) { setError(caught); }
    finally { setBusy(false); }
  }
  return <div className="auth-wrap"><form className="card auth-card" onSubmit={submit}>
    <h1>UIABO Operational Portal</h1>
    <p className="muted">Your System Admin creates your staff login and assigns portal access. Staff accounts are separate from app accounts.</p>
    {sessionNotice && <p className="error-box" role="alert">{sessionNotice}</p>}
    <PortalChoice value={selectedPortal} disabled={busy} onChange={setSelectedPortal} />
    <Field label="Staff login"><input type="email" required value={email} autoComplete="username" placeholder="name@uiabo.ai" onChange={e => setEmail(e.target.value)} /></Field>
    <Field label="Password"><input type="password" required value={password} autoComplete="current-password" onChange={e => setPassword(e.target.value)} /></Field>
    <ErrorBox error={error} />
    {notice && <p className="notice">{notice}</p>}
    <Button type="submit" loading={busy}>Log in to {PORTAL_ROLES[selectedPortal]}</Button>
    <button className="linklike" type="button" disabled={busy} onClick={reset}>Forgot password?</button>
    <p className="small muted">Internal @uiabo.ai addresses are login identifiers, not email inboxes. Ask your System Admin for a temporary password if you cannot sign in. Existing authorised administrator logins remain supported.</p>
  </form></div>;
}

export function ChangeStaffPasswordScreen() {
  const { changeStaffPassword, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function submit(event) {
    event.preventDefault(); setError(null);
    if (password !== confirm) { setError(new Error('The new passwords do not match.')); return; }
    setBusy(true);
    try { await changeStaffPassword(current, password); }
    catch (caught) { setError(caught); }
    finally { setBusy(false); }
  }
  return <div className="auth-wrap"><form className="card auth-card" onSubmit={submit}>
    <h1>Set your staff password</h1>
    <p>Replace the temporary password from your System Admin before opening the portal.</p>
    <Field label="Temporary password"><input type="password" required autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>
    <Field label="New password (at least 12 characters)"><input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
    <Field label="Confirm new password"><input type="password" required autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></Field>
    <ErrorBox error={error} />
    <Button type="submit" loading={busy}>Set password and continue</Button>
    <Button secondary disabled={busy} onClick={logout}>Log out</Button>
  </form></div>;
}

export function VerifyScreen() {
  const { firebaseUser, resendVerification, checkVerification, logout, registrationNotice } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState(null);

  async function resend() {
    setBusy(true);
    setError(null);
    try {
      await resendVerification();
      setNotice('Verification email sent. Check the inbox for ' + firebaseUser.email + '.');
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    setBusy(true);
    setError(null);
    try {
      const verified = await checkVerification();
      if (!verified) setNotice('Still not verified. Click the link in the email first, then try again.');
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <h1>Verify your email</h1>
        <p className="muted">
          A verification link was sent to <strong>{firebaseUser?.email}</strong>.
          Operational access requires a verified email address.
        </p>
        {registrationNotice && <p className="notice">{registrationNotice}</p>}
        <ErrorBox error={error} />
        {notice && <p className="notice">{notice}</p>}
        <div className="row">
          <Button secondary disabled={busy} onClick={resend}>Resend email</Button>
          <Button disabled={busy} loading={busy} onClick={check}>I have verified — continue</Button>
        </div>
        <div className="auth-links">
          <button type="button" className="linklike" onClick={logout}>Use a different account</button>
        </div>
      </div>
    </div>
  );
}
