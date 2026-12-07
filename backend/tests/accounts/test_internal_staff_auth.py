from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from google.cloud import firestore
from app.accounts.staff_auth import StaffAuthService, get_staff_auth_service, password_matches, login_key
from app.accounts.repository import FirestoreAccountRepository, get_account_repository
from app.auth.dependencies import get_verified_user
from app.portal.audit import get_audit_store
from app.main import app

NOW = datetime(2026, 11, 13, 12, tzinfo=timezone.utc)


class Ref:
    def __init__(self, db, key): self.db, self.key = db, key
    def get(self, transaction=None):
        if transaction: assert not transaction.writes, 'Read before writes'
        data = deepcopy(self.db.docs.get(self.key))
        return SimpleNamespace(id=self.key[1], exists=data is not None, to_dict=lambda: data)
    def set(self, data, merge=False):
        self.db.docs[self.key] = {**(self.db.docs.get(self.key, {}) if merge else {}), **deepcopy(data)}
    def update(self, data):
        assert self.key in self.db.docs
        self.db.docs[self.key].update(deepcopy(data))
    def delete(self): self.db.docs.pop(self.key, None)


class Tx:
    def __init__(self, db): self.db, self.writes = db, []
    def create(self, ref, data): self.writes.append(('create', ref, data, False))
    def set(self, ref, data, merge=False): self.writes.append(('set', ref, data, merge))
    def update(self, ref, data): self.writes.append(('update', ref, data, False))
    def delete(self, ref): self.writes.append(('delete', ref, {}, False))
    def commit(self):
        snapshot = deepcopy(self.db.docs)
        try:
            for op, ref, data, merge in self.writes:
                if op == 'create':
                    assert ref.key not in self.db.docs
                    ref.set(data)
                elif op == 'set': ref.set(data, merge)
                elif op == 'update': ref.update(data)
                else: ref.delete()
        except Exception:
            self.db.docs = snapshot
            raise


class DB:
    def __init__(self): self.docs = {}
    def collection(self, name):
        return SimpleNamespace(document=lambda key: Ref(self, (name, key)),
            stream=lambda: [Ref(self, key).get() for key in self.docs if key[0] == name])
    def transaction(self): return Tx(self)


@pytest.fixture
def setup(monkeypatch):
    def transactional(fn):
        def run(tx):
            result = fn(tx); tx.commit(); return result
        return run
    monkeypatch.setattr(firestore, 'transactional', transactional)
    now = [NOW]; db = DB()
    db.docs[('users', 'owner')] = {
        'uid': 'owner', 'name': 'Owner', 'email': 'owner@example.org', 'email_verified': True,
        'account_type': 'staff', 'role': 'staff', 'operational_roles': ['system_admin'],
        'account_status': 'active', 'profile': {}, 'storage_used_bytes': 0, 'storage_quota_bytes': 0,
        'created_at': NOW, 'updated_at': NOW, 'last_login_at': NOW}
    service = StaffAuthService(db, lambda: now[0])
    return service, db, now


def create(service, username='tester', roles=None, actor='owner'):
    return service.create(actor_uid=actor, full_name='Test Staff Member', display_name='Tester',
        username=username, roles=roles or ['data_engineer'], audit_id='audit-create-'+username)


def test_creation_has_no_firebase_identity_and_stores_no_plain_password(setup, monkeypatch):
    from firebase_admin import auth
    monkeypatch.setattr(auth, 'create_user', lambda **kw: pytest.fail('No Firebase account may be created'))
    service, db, _ = setup
    profile, password = create(service)
    assert profile['email'] == 'tester@uiabo.ai' and profile['email_verified'] is False
    assert profile['profile']['full_name'] == 'Test Staff Member'
    assert profile['profile']['password_change_required'] is True
    cred = db.docs[('staff_credentials', profile['uid'])]
    assert password_matches(password, cred) and password not in repr(db.docs)
    assert not any(key[0] == 'usage_allowances' for key in db.docs)
    with pytest.raises(HTTPException) as duplicate: create(service)
    assert duplicate.value.status_code == 409


def test_creation_rechecks_admin_inside_transaction_and_rejects_unknown_actor(setup):
    service, db, _ = setup
    before = deepcopy(db.docs)
    with pytest.raises(HTTPException): create(service, actor='non-admin')
    assert db.docs == before
    db.docs[('users', 'owner')]['operational_roles'] = []
    with pytest.raises(HTTPException): create(service)
    assert not any(key[0] == 'staff_credentials' for key in db.docs)


def test_temporary_session_cannot_use_portal_before_rotation_and_old_sessions_end(setup):
    service, db, _ = setup
    profile, password = create(service)
    token, _, _ = service.login(profile['email'], password)
    user = service.authenticate(token, '/portal/me')
    assert user.email_verified is False and user.auth_provider == 'internal_staff'
    assert get_verified_user(user) == user
    with pytest.raises(HTTPException) as denied: service.authenticate(token, '/portal/runs')
    assert denied.value.detail['error_code'] == 'STAFF_PASSWORD_CHANGE_REQUIRED'
    new_token, profile, _ = service.change_password(user.uid, password, 'A different long password!')
    assert profile['profile']['password_change_required'] is False
    with pytest.raises(HTTPException): service.authenticate(token, '/portal/me')
    assert service.authenticate(new_token, '/portal/runs').uid == user.uid
    with pytest.raises(HTTPException): service.login(user.email, password)
    service.logout(new_token)
    with pytest.raises(HTTPException): service.authenticate(new_token, '/portal/runs')
    assert new_token not in repr(db.docs)


def test_wrong_login_is_generic_and_bounded_for_unknown_and_known_accounts(setup):
    service, _, _ = setup
    profile, _ = create(service)
    for email in [profile['email'], 'unknown@uiabo.ai']:
        for _ in range(8):
            with pytest.raises(HTTPException) as rejected: service.login(email, 'wrong password')
            assert rejected.value.detail['error_code'] == 'STAFF_LOGIN_INVALID'
        with pytest.raises(HTTPException) as limited: service.login(email, 'wrong password')
        assert limited.value.status_code == 429


def test_staff_password_can_include_unicode_characters(setup):
    service, _, _ = setup
    profile, password = create(service)
    chosen = 'A long staff password with £ and 中文'
    service.change_password(profile['uid'], password, chosen)
    token, _, _ = service.login(profile['email'], chosen)
    assert service.authenticate(token, '/portal/runs').uid == profile['uid']


def test_internal_system_admin_can_provision_after_replacing_temporary_password(setup):
    from app.accounts.dependencies import get_system_admin
    service, db, _ = setup
    profile, password = create(service, roles=['data_engineer','system_admin'])
    token, _, _ = service.change_password(profile['uid'], password, 'A new administrator password!')
    identity = service.authenticate(token, '/admin/staff')
    administrator = get_system_admin(identity, FirestoreAccountRepository(db,clock=lambda: NOW))
    assert set(administrator.operational_roles) == {'data_engineer','system_admin'}
    child, _ = create(service, username='second-staff', actor=administrator.uid)
    assert child['account_type']=='staff' and child['operational_roles']==['data_engineer']


@pytest.mark.parametrize('roles', [['data_engineer'], ['system_admin'], []])
def test_internal_role_reduction_does_not_require_email_verification(setup, roles):
    service, db, _ = setup
    profile, _ = create(service, roles=['data_engineer', 'system_admin'])
    identity, _ = service.identity(uid=profile['uid'])
    result = FirestoreAccountRepository(db, clock=lambda: NOW).change_portal_roles(identity, roles,
        actor_uid='owner', reason='Remove unnecessary permissions',
        expected_roles=['data_engineer','system_admin'], audit_id='role-reduction')
    assert result.operational_roles == sorted(roles)
    assert result.email_verified is False
    assert result.profile['staff_auth_provider'] == 'internal'


def test_legacy_unverified_identity_can_lose_permissions_but_cannot_gain_them(setup):
    from app.accounts.staff import role_change_data
    from app.auth.models import AuthenticatedUser
    _, db, _ = setup
    target = {**db.docs['users','owner'], 'uid':'legacy', 'email_verified':False,
              'operational_roles':['data_engineer','system_admin']}
    identity = AuthenticatedUser(uid='legacy',email='legacy@example.org',email_verified=False)
    reduced, _ = role_change_data(db.docs['users','owner'],target,actor_uid='owner',identity=identity,
        roles=['data_engineer'],reason='Reduce access',now=NOW)
    assert reduced['operational_roles']==['data_engineer']
    with pytest.raises(HTTPException) as rejected:
        role_change_data(db.docs['users','owner'],reduced,actor_uid='owner',identity=identity,
            roles=['data_engineer','system_admin'],reason='Add access',now=NOW)
    assert rejected.value.detail['error_code']=='STAFF_ACCOUNT_NOT_READY'


@pytest.mark.parametrize('elapsed', [timedelta(minutes=30), timedelta(hours=8)])
def test_session_expires_on_server(setup, elapsed):
    service, _, now = setup
    profile, password = create(service)
    token, _, _ = service.login(profile['email'], password)
    now[0] += elapsed
    with pytest.raises(HTTPException): service.authenticate(token, '/portal/me')


def test_temporary_password_expires_and_admin_reset_invalidates_existing_sessions(setup):
    service, _, now = setup
    profile, password = create(service)
    token, _, _ = service.login(profile['email'], password)
    replacement = service.reset_password(profile['uid'], 'owner')
    with pytest.raises(HTTPException): service.authenticate(token, '/portal/me')
    with pytest.raises(HTTPException): service.login(profile['email'], password)
    service.login(profile['email'], replacement)
    now[0] += timedelta(days=7)
    with pytest.raises(HTTPException) as expired: service.login(profile['email'], replacement)
    assert expired.value.detail['error_code'] == 'TEMPORARY_PASSWORD_EXPIRED'


def test_suspension_and_revocation_are_enforced_on_existing_token(setup):
    service, db, _ = setup
    profile, password = create(service)
    token, _, _ = service.login(profile['email'], password)
    db.docs[('users', profile['uid'])]['account_status'] = 'suspended'
    with pytest.raises(HTTPException): service.authenticate(token, '/portal/me')
    service.revoke(profile['uid'])
    db.docs[('users', profile['uid'])]['account_status'] = 'active'
    with pytest.raises(HTTPException): service.authenticate(token, '/portal/me')


def test_account_search_filters_before_limit_so_staff_are_not_hidden_by_app_users(setup):
    service, db, _ = setup
    for i in range(5):
        db.docs[('users', 'app'+str(i))] = {**db.docs[('users','owner')], 'uid':'app'+str(i), 'account_type':'app', 'role':'free', 'operational_roles':[]}
    staff, _ = create(service)
    repo = FirestoreAccountRepository(db, clock=lambda: NOW)
    assert [u.uid for u in repo.search_profiles(account_type='staff', limit=2)] == ['owner', staff['uid']]
    assert all(u.account_type == 'app' for u in repo.search_profiles(account_type='app'))


def test_internal_staff_api_flow_and_role_gate_without_firebase_user(setup, monkeypatch):
    from app.auth import dependencies
    from app.accounts import staff_auth
    from app.pipeline.orchestration.run_recorder import get_run_store, InMemoryRunStore
    service, db, _ = setup
    monkeypatch.setenv('ACCOUNT_DELETION_WORKER_ENABLED','0')
    monkeypatch.setattr(staff_auth, 'get_staff_auth_service', lambda: service)
    def firebase_token(token):
        assert token == 'owner-token'
        return {'uid':'owner', 'email':'owner@example.org', 'email_verified':True}
    monkeypatch.setattr(dependencies, 'verify_firebase_id_token', firebase_token)
    class Audit:
        def write(self, key, value): db.collection('operational_audit').document(key).set(value, merge=True)
    app.dependency_overrides[get_audit_store] = Audit
    app.dependency_overrides[get_staff_auth_service] = lambda: service
    app.dependency_overrides[get_account_repository] = lambda: FirestoreAccountRepository(db,clock=lambda: NOW)
    app.dependency_overrides[get_run_store] = InMemoryRunStore
    try:
        with TestClient(app) as client:
            body={'full_name':'Test Member','display_name':'Test','username':'testapi','operational_roles':['data_engineer']}
            assert client.post('/admin/staff',json=body).status_code == 401
            result=client.post('/admin/staff',json=body,headers={'Authorization':'Bearer owner-token'})
            assert result.status_code == 201 and result.headers['cache-control']=='no-store'
            created=result.json()
            response=client.post('/portal/auth/login',json={'email':'testapi@uiabo.ai','password':created['temporary_password']})
            assert response.status_code == 200
            first=response.json()['token'];headers={'Authorization':'Bearer '+first}
            assert client.get('/portal/runs/summary',headers=headers).status_code==403
            assert client.post('/admin/staff',json=body,headers=headers).status_code==403
            changed=client.post('/portal/auth/password',headers=headers,json={'current_password':created['temporary_password'],'new_password':'New long password for staff!'}).json()
            headers={'Authorization':'Bearer '+changed['token']}
            assert client.get('/portal/runs/summary',headers=headers).status_code==200
            assert client.get('/portal/session?portal_role=system_admin',headers=headers).status_code==403
            assert client.get('/admin/users',headers=headers).status_code==403
            assert client.get('/account/me',headers=headers).status_code==403
            assert client.post('/portal/auth/logout',json={},headers=headers).status_code==200
            assert client.get('/portal/me',headers=headers).status_code==401
            # Reproduce the partial-demotion path from Find users. It must
            # preserve the internal provider without a Firebase lookup.
            target, _ = create(service, username='role-target',roles=['data_engineer','system_admin'])
            owner_headers={'Authorization':'Bearer owner-token'}
            for roles in [['data_engineer'], []]:
                previous=db.docs['users',target['uid']]['operational_roles']
                response=client.patch(f"/admin/users/{target['uid']}/roles",headers=owner_headers,
                    json={'operational_roles':roles,'expected_roles':previous,'reason':'Reduce staff access'})
                assert response.status_code==200,response.text
                assert response.json()['operational_roles']==roles
                assert response.json()['email_verified'] is False
            response=client.patch(f"/admin/users/{target['uid']}/roles",headers=owner_headers,
                json={'operational_roles':['data_engineer'],'expected_roles':[],'reason':'Restore engineering access'})
            assert response.status_code==200,response.text
            assert created['temporary_password'] not in repr(db.docs)
    finally:
        app.dependency_overrides.clear()
