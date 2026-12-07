from copy import deepcopy
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock

import pytest
from app.accounts import cleanup_job


class FakeDatabase:
    def __init__(self): self.data = None
    def collection(self, name): return self
    def document(self, name): return self
    def transaction(self): return self
    def get(self, **kwargs): return self
    def to_dict(self): return deepcopy(self.data)
    def set(self, ref, data): self.data = deepcopy(data)
    def delete(self, ref): self.data = None


@pytest.fixture
def lease(monkeypatch):
    monkeypatch.setattr(cleanup_job.firestore, "transactional", lambda f: f)
    db = FakeDatabase()
    now = datetime(2026, 11, 10, tzinfo=timezone.utc)
    return db, cleanup_job.CleanupLease(db, lambda: now), now


def test_lease_blocks_overlap_and_recovers_after_expiry(lease):
    db, lock, now = lease
    assert lock.acquire("first")
    assert not lock.acquire("second")
    lock.clock = lambda: now + timedelta(minutes=21)
    assert lock.acquire("second")
    lock.release("first")
    assert db.data["token"] == "second"
    lock.release("second")
    assert db.data is None


def test_cleanup_releases_lease_on_error_for_retry(lease):
    db, lock, _ = lease
    service = Mock()
    service.run_pending.side_effect = RuntimeError("temporary failure")
    with pytest.raises(RuntimeError):
        cleanup_job.run_once(service, lock)
    assert db.data is None
    service.run_pending.assert_called_once()


def test_overlapping_job_does_not_process_accounts(lease):
    _, lock, _ = lease
    assert lock.acquire("already-running")
    service = Mock()
    assert cleanup_job.run_once(service, lock) is False
    service.run_pending.assert_not_called()


def test_hosted_api_does_not_start_embedded_cleanup(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.accounts.deletion import get_deletion_service
    factory = Mock(side_effect=AssertionError("Hosted API must not run cleanup"))
    monkeypatch.setenv("ACCOUNT_DELETION_WORKER_ENABLED", "0")
    app.dependency_overrides[get_deletion_service] = factory
    try:
        with TestClient(app) as client:
            assert client.get("/health").status_code == 200
        factory.assert_not_called()
    finally:
        app.dependency_overrides.pop(get_deletion_service, None)
