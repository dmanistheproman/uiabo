"""Admin-created internal staff identities; no Firebase Auth user is created.

Passwords use salted scrypt hashes. Opaque session tokens are stored only as
SHA-256 hashes. Password rotation revokes prior sessions. Secret collections
must remain inaccessible to client SDKs; only the server accesses them.
"""
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from hashlib import sha256, scrypt
from hmac import compare_digest
import base64
import secrets
import re
from uuid import uuid4

from fastapi import HTTPException
from google.cloud import firestore
from app.auth.models import AuthenticatedUser
from app.firebase import get_firestore_client
from app.accounts.roles import stored_operational_roles

PREFIX = "uiabo_staff_"
DOMAIN = "uiabo.ai"
IDLE = timedelta(minutes=30)
LIFETIME = timedelta(hours=8)
TEMP_LIFETIME = timedelta(days=7)
LIMITED_PATHS = {"/portal/auth/session", "/portal/auth/password", "/portal/auth/logout", "/portal/me"}


def fail(code, message, status=403):
    raise HTTPException(status, detail={"error_code": code, "message": message})


def password_hash(password, salt):
    return base64.b64encode(scrypt(password.encode(), salt=base64.b64decode(salt), n=16384, r=8, p=1, dklen=32)).decode()


def new_password_record(password):
    salt = base64.b64encode(secrets.token_bytes(16)).decode()
    return {"password_salt": salt, "password_hash": password_hash(password, salt), "session_version": uuid4().hex}


def password_matches(password, record):
    return compare_digest(password_hash(password, record["password_salt"]), record["password_hash"])


def temporary_password():
    return secrets.token_urlsafe(18)


def login_key(email):
    return sha256(email.strip().lower().encode()).hexdigest()


def internal_profile(profile):
    return bool(profile and profile.get("account_type") == "staff" and profile.get("profile", {}).get("staff_auth_provider") == "internal")


def require_admin(actor):
    if not actor or actor.get("account_status") != "active" or "system_admin" not in stored_operational_roles(actor):
        fail("ADMIN_ACCESS_DENIED", "Active System Admin access is required.")


class StaffAuthService:
    def __init__(self, client=None, clock=None):
        self._client = client
        self.clock = clock or (lambda: datetime.now(timezone.utc))

    @property
    def db(self):
        return self._client if self._client is not None else get_firestore_client()

    def create(self, *, actor_uid, full_name, display_name, username, roles, audit_id):
        if not roles or set(roles) - {"data_engineer", "system_admin"}:
            fail("INVALID_STAFF_ROLES", "Choose Data Engineer, System Admin, or both.", 422)
        if not audit_id:
            fail("AUDIT_UNAVAILABLE", "Account creation could not be recorded. Please retry.", 503)
        email = username.lower() + "@" + DOMAIN
        uid = "staff_" + uuid4().hex
        now = self.clock()
        password = temporary_password()
        cred = {**new_password_record(password), "uid": uid, "email": email,
                "must_change_password": True, "temporary_expires_at": now + TEMP_LIFETIME,
                "created_at": now, "updated_at": now}
        profile = {"uid": uid, "name": display_name, "email": email, "email_verified": False,
                   "account_type": "staff", "role": "staff", "operational_roles": sorted(set(roles)),
                   "account_status": "active", "storage_used_bytes": 0, "storage_quota_bytes": 0,
                   "last_login_at": None, "created_at": now, "updated_at": now,
                   "profile": {"full_name": full_name, "staff_auth_provider": "internal",
                               "password_change_required": True, "created_by": actor_uid}}
        index = self.db.collection("staff_login_index").document(login_key(email))

        @firestore.transactional
        def create(tx):
            actor = self.db.collection("users").document(actor_uid).get(transaction=tx).to_dict()
            existing = index.get(transaction=tx).to_dict()
            require_admin(actor)
            if existing:
                fail("STAFF_LOGIN_EXISTS", "That staff login already exists. Choose another login name.", 409)
            tx.create(self.db.collection("users").document(uid), profile)
            tx.create(self.db.collection("staff_credentials").document(uid), cred)
            tx.create(index, {"uid": uid, "email": email})
            tx.set(self.db.collection("operational_audit").document(audit_id), {
                "change_applied": True, "committed_at": now, "actor_role": "system_admin",
                "actor_mask": sha256(actor_uid.encode()).hexdigest()[:16],
                "target_mask": sha256(uid.encode()).hexdigest()[:16],
                "action_details": {"after": profile["operational_roles"], "reason": "New internal staff account"}}, merge=True)
        create(self.db.transaction())
        return profile, password

    def _attempt(self, key):
        now = self.clock()
        ref = self.db.collection("staff_login_attempts").document(key)
        @firestore.transactional
        def attempt(tx):
            data = ref.get(transaction=tx).to_dict() or {}
            if data.get("reset_at", now) <= now:
                data = {"count": 0, "reset_at": now + timedelta(minutes=15)}
            if data.get("count", 0) >= 8:
                fail("STAFF_LOGIN_LIMITED", "Too many sign-in attempts. Wait 15 minutes and try again.", 429)
            tx.set(ref, {"count": data.get("count", 0) + 1, "reset_at": data.get("reset_at", now + timedelta(minutes=15))})
        attempt(self.db.transaction())

    def _session(self, uid, version, now):
        token = PREFIX + secrets.token_urlsafe(32)
        record = {"uid": uid, "session_version": version, "created_at": now,
                  "last_seen_at": now, "expires_at": now + LIFETIME}
        return token, self.db.collection("staff_sessions").document(sha256(token.encode()).hexdigest()), record

    def login(self, email, password):
        email = email.strip().lower()
        key = login_key(email)
        self._attempt(key)
        index = self.db.collection("staff_login_index").document(key).get().to_dict() or {}
        uid = index.get("uid")
        cred = self.db.collection("staff_credentials").document(uid).get().to_dict() if uid else None
        # Perform the same KDF for an unknown login to reduce timing disclosure.
        dummy = {"password_salt": "AAAAAAAAAAAAAAAAAAAAAA==", "password_hash": "A" * 44}
        matches = password_matches(password, cred or dummy)
        if not cred or not matches:
            fail("STAFF_LOGIN_INVALID", "The staff login or password is incorrect.", 401)
        now = self.clock()
        token, session_ref, record = self._session(uid, cred["session_version"], now)
        @firestore.transactional
        def finish(tx):
            current = self.db.collection("staff_credentials").document(uid).get(transaction=tx).to_dict()
            ref = self.db.collection("users").document(uid)
            profile = ref.get(transaction=tx).to_dict()
            if not current or current["session_version"] != cred["session_version"]:
                fail("STAFF_LOGIN_INVALID", "The staff login or password is incorrect.", 401)
            if not internal_profile(profile) or profile.get("account_status") != "active":
                fail("ACCOUNT_UNAVAILABLE", "This staff account is unavailable.")
            if current.get("must_change_password") and current["temporary_expires_at"] <= now:
                fail("TEMPORARY_PASSWORD_EXPIRED", "Ask a System Admin for a new temporary password.")
            tx.create(session_ref, record)
            tx.update(ref, {"last_login_at": now})
            tx.delete(self.db.collection("staff_login_attempts").document(key))
            return {**profile, "last_login_at": now}
        profile = finish(self.db.transaction())
        return token, profile, record["expires_at"]

    def authenticate(self, token, path):
        if not re.fullmatch(re.escape(PREFIX) + r"[A-Za-z0-9_-]{43}", token):
            fail("AUTHENTICATION_REQUIRED", "Please sign in again.", 401)
        ref = self.db.collection("staff_sessions").document(sha256(token.encode()).hexdigest())
        now = self.clock()
        @firestore.transactional
        def read(tx):
            session = ref.get(transaction=tx).to_dict()
            if not session or session["expires_at"] <= now or session["last_seen_at"] + IDLE <= now:
                fail("AUTHENTICATION_REQUIRED", "Your staff session expired. Please sign in again.", 401)
            uid = session["uid"]
            profile = self.db.collection("users").document(uid).get(transaction=tx).to_dict()
            cred = self.db.collection("staff_credentials").document(uid).get(transaction=tx).to_dict()
            if not internal_profile(profile) or profile.get("account_status") != "active" or not cred or cred["session_version"] != session["session_version"]:
                fail("AUTHENTICATION_REQUIRED", "Please sign in again.", 401)
            if cred.get("must_change_password"):
                if cred["temporary_expires_at"] <= now:
                    fail("TEMPORARY_PASSWORD_EXPIRED", "Ask a System Admin for a new temporary password.")
                if path not in LIMITED_PATHS:
                    fail("STAFF_PASSWORD_CHANGE_REQUIRED", "Replace your temporary password before continuing.")
            tx.update(ref, {"last_seen_at": now})
            return AuthenticatedUser(uid=uid, email=profile["email"], email_verified=False,
                                     auth_provider="internal_staff", auth_time=int(session["created_at"].timestamp()))
        return read(self.db.transaction())

    def change_password(self, uid, current_password, new_password):
        cred_ref = self.db.collection("staff_credentials").document(uid)
        cred = cred_ref.get().to_dict()
        if not cred or not password_matches(current_password, cred):
            fail("CURRENT_PASSWORD_INVALID", "Your current password is incorrect.", 400)
        if compare_digest(current_password.encode(), new_password.encode()):
            fail("PASSWORD_UNCHANGED", "Choose a different password.", 400)
        now = self.clock()
        replacement = {**new_password_record(new_password), "must_change_password": False, "updated_at": now}
        token, ref, session = self._session(uid, replacement["session_version"], now)
        @firestore.transactional
        def change(tx):
            current = cred_ref.get(transaction=tx).to_dict()
            profile_ref = self.db.collection("users").document(uid)
            profile = profile_ref.get(transaction=tx).to_dict()
            if not current or current["session_version"] != cred["session_version"] or not internal_profile(profile) or profile["account_status"] != "active":
                fail("AUTHENTICATION_REQUIRED", "Please sign in again.", 401)
            details = {**profile["profile"], "password_change_required": False}
            tx.update(cred_ref, replacement)
            tx.update(profile_ref, {"profile": details, "updated_at": now})
            tx.create(ref, session)
            return {**profile, "profile": details, "updated_at": now}
        profile = change(self.db.transaction())
        return token, profile, session["expires_at"]

    def reset_password(self, uid, actor_uid):
        if uid == actor_uid:
            fail("SELF_PASSWORD_RESET", "Change your own password from Profile.", 409)
        now = self.clock()
        password = temporary_password()
        replacement = {**new_password_record(password), "must_change_password": True,
                       "temporary_expires_at": now + TEMP_LIFETIME, "updated_at": now}
        @firestore.transactional
        def reset(tx):
            actor = self.db.collection("users").document(actor_uid).get(transaction=tx).to_dict()
            ref = self.db.collection("users").document(uid)
            profile = ref.get(transaction=tx).to_dict()
            cred_ref = self.db.collection("staff_credentials").document(uid)
            cred = cred_ref.get(transaction=tx).to_dict()
            require_admin(actor)
            if not internal_profile(profile) or not cred:
                fail("INTERNAL_STAFF_REQUIRED", "This action is for internal staff accounts only.", 409)
            if profile["account_status"] != "active":
                fail("ACCOUNT_UNAVAILABLE", "Restore this account before resetting its password.")
            tx.update(cred_ref, replacement)
            tx.update(ref, {"profile": {**profile["profile"], "password_change_required": True}, "updated_at": now})
        reset(self.db.transaction())
        return password

    def revoke(self, uid):
        self.db.collection("staff_credentials").document(uid).update({"session_version": uuid4().hex})

    def logout(self, token):
        self.db.collection("staff_sessions").document(sha256(token.encode()).hexdigest()).delete()

    def identity(self, *, uid=None, email=None):
        if not uid:
            index = self.db.collection("staff_login_index").document(login_key(email)).get().to_dict() or {}
            uid = index.get("uid")
        profile = self.db.collection("users").document(uid).get().to_dict() if uid else None
        if not internal_profile(profile):
            fail("STAFF_ACCOUNT_NOT_FOUND", "Create this staff account from the System Admin portal first.", 404)
        return AuthenticatedUser(uid=uid, email=profile["email"], email_verified=False, auth_provider="internal_staff"), profile["name"]


@lru_cache
def get_staff_auth_service():
    return StaffAuthService()
