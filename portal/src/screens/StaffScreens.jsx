import React, { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, ErrorBox, Field } from '../components/ui';
import { createStaffAccount, resetStaffPassword, updatePortalRoles, convertStaffToApp } from '../services/api';
import { PORTAL_ROLES, portalRoles } from '../utils/portalAccess';

export function RoleChoices({ value, onChange, disabled = false, keepAdmin = false }) {
  return <fieldset className="role-choices" disabled={disabled}>
    <legend>Portal permissions</legend>
    {Object.entries(PORTAL_ROLES).map(([role, label]) => <label className="inline-label" key={role}>
      <input type="checkbox" checked={value.includes(role)} disabled={keepAdmin && role === 'system_admin'}
        onChange={event => onChange(event.target.checked ? [...value, role] : value.filter(item => item !== role))} />
      {label}
    </label>)}
  </fieldset>;
}

export function FormerStaffConversion({ user, onSaved, onReload }) {
  const { firebaseUser } = useAuth();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const eligible = !portalRoles(user).length && user.account_status === 'active'
    && user.email_verified && user.uid !== firebaseUser.uid;
  async function convert(event) {
    event.preventDefault();
    if (!eligible || busy || !reason.trim()) return;
    if (!window.confirm(`Convert ${user.email} into a Free app account? They will use the same email and password to sign in to the app. This account will no longer be a staff account.`)) return;
    setBusy(true); setError(null);
    try { onSaved(await convertStaffToApp(firebaseUser, user.uid, reason.trim())); }
    catch (caught) { setError(caught); }
    finally { setBusy(false); }
  }
  return <Card title="Reuse a former staff account in the app">
    <p>Use this only when the person no longer needs staff access. They keep their existing email and password, receive a Free app account, and sign in instead of registering again.</p>
    {!eligible && <p className="muted">Remove all portal permissions first. The account must be active, email-verified, and different from your own account.</p>}
    <ErrorBox error={error} onRetry={onReload} />
    <form className="stack-form" onSubmit={convert}>
      <Field label="Reason for conversion"><textarea value={reason} maxLength={500}
        disabled={!eligible || busy} onChange={event => setReason(event.target.value)} /></Field>
      <Button type="submit" loading={busy} disabled={!eligible || !reason.trim()}>Convert to Free app account</Button>
    </form>
  </Card>;
}

export function RoleEditor({ user, onSaved, onReload }) {
  const { firebaseUser } = useAuth();
  const original = portalRoles(user);
  const [roles, setRoles] = useState(original);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  useEffect(() => { setRoles(portalRoles(user)); }, [user.updated_at]);
  const changed = [...roles].sort().join() !== [...original].sort().join();
  async function save(event) {
    event.preventDefault();
    if (!window.confirm(`Change portal access for ${user.email} to ${roles.map(role => PORTAL_ROLES[role]).join(' and ') || 'no portal access'}?`)) return;
    setBusy(true); setError(null); setNotice('');
    try {
      const updated = await updatePortalRoles(firebaseUser, user.uid, roles, original, reason.trim());
      onSaved(updated); setReason(''); setNotice('Portal permissions saved. They apply on the next request.');
    } catch (caught) { setError(caught); }
    finally { setBusy(false); }
  }
  return <Card title="Staff portal access">
    <p className="muted">Choose either role, both roles, or clear both to remove portal access. This staff account is separate from the UIABO app.</p>
    <form className="stack-form" onSubmit={save}>
      <RoleChoices value={roles} onChange={setRoles} disabled={busy}
        keepAdmin={user.uid === firebaseUser.uid} />
      {user.uid === firebaseUser.uid && <p className="small muted">Another active administrator must remove your System Admin permission.</p>}
      <Field label="Reason for this change"><textarea required maxLength={500} value={reason} disabled={busy}
        onChange={event => setReason(event.target.value)} rows={2} /></Field>
      <ErrorBox error={error} />
      {error?.code === 'PERMISSIONS_CHANGED' && <Button secondary onClick={onReload}>Reload account</Button>}
      {notice && <p className="notice" role="status">{notice}</p>}
      <Button type="submit" disabled={!changed || !reason.trim() || busy} loading={busy}>Save permissions</Button>
    </form>
  </Card>;
}

export function CredentialNotice({ email, password, onDismiss }) {
  const [visible, setVisible] = useState(false);
  return <div className="notice" role="status">
    <h3>Temporary staff credentials</h3>
    <p>Share these privately with the staff member. The password is shown only in this response and must be replaced at first sign-in. It expires after 7 days.</p>
    <Field label="Staff login"><input readOnly value={email} autoComplete="off" /></Field>
    <Field label="Temporary password"><input readOnly type={visible ? 'text' : 'password'} value={password} autoComplete="off" /></Field>
    <div className="row">
      <Button secondary small onClick={() => setVisible(!visible)}>{visible ? 'Hide password' : 'Show password'}</Button>
      <Button secondary small onClick={onDismiss}>Dismiss credentials</Button>
    </div>
  </div>;
}

export function StaffPasswordReset({ user }) {
  const { firebaseUser } = useAuth();
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function reset() {
    if (!window.confirm(`Generate a new temporary password for ${user.email}? Existing staff sessions will end.`)) return;
    setBusy(true); setError(null); setResult(null);
    try { setResult(await resetStaffPassword(firebaseUser, user.uid)); }
    catch (caught) { setError(caught); }
    finally { setBusy(false); }
  }
  return <Card title="Staff password">
    <p>This internal login has no email inbox. Generate a temporary password when the staff member cannot sign in.</p>
    <ErrorBox error={error} />
    <Button secondary loading={busy} disabled={user.account_status !== 'active' || user.uid === firebaseUser.uid} onClick={reset}>Generate temporary password</Button>
    {result && <CredentialNotice email={user.email} password={result.temporary_password} onDismiss={() => setResult(null)} />}
  </Card>;
}

export function ProvisioningScreen({ onOpenUser }) {
  const { firebaseUser } = useAuth();
  const [fullName, setFullName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [roles, setRoles] = useState(['data_engineer']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  async function submit(event) {
    event.preventDefault();
    if (!window.confirm(`Create ${username}@uiabo.ai with ${roles.map(role => PORTAL_ROLES[role]).join(' and ')} access?`)) return;
    setBusy(true); setError(null); setResult(null);
    try {
      setResult(await createStaffAccount(firebaseUser, { full_name: fullName.trim(), display_name: displayName.trim(), username: username.trim(), operational_roles: roles }));
    } catch (caught) { setError(caught); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    <h1>Create staff account</h1>
    <Card title="New staff member">
      <p>Choose a staff login and assign portal permissions. The account is stored by UIABO and can sign in using its temporary password. No verification email is needed.</p>
      <p className="muted">An @uiabo.ai login does not create an email inbox. Staff accounts have no app membership or check allowance.</p>
      <form className="stack-form" onSubmit={submit}>
        <Field label="Full name"><input required maxLength={100} value={fullName} disabled={busy} autoComplete="off" onChange={e => setFullName(e.target.value)} /></Field>
        <Field label="Display name"><input required maxLength={80} value={displayName} disabled={busy} autoComplete="off" onChange={e => setDisplayName(e.target.value)} /></Field>
        <Field label="Staff login name"><div className="row"><input required minLength={2} maxLength={64} pattern="[a-z0-9][a-z0-9._-]*[a-z0-9]" value={username} disabled={busy} autoComplete="off" placeholder="e.g. nathan" onChange={e => setUsername(e.target.value.toLowerCase())} /><strong>@uiabo.ai</strong></div></Field>
        <RoleChoices value={roles} onChange={setRoles} disabled={busy} />
        <ErrorBox error={error} />
        <Button type="submit" disabled={busy || !roles.length || !fullName.trim() || !displayName.trim() || !username.trim()} loading={busy}>Create staff account</Button>
      </form>
      {result && <>
        <CredentialNotice email={result.account.email} password={result.temporary_password} onDismiss={() => setResult(null)} />
        <Button secondary small onClick={() => onOpenUser(result.account.uid)}>View staff account</Button>
      </>}
    </Card>
  </div>;
}
