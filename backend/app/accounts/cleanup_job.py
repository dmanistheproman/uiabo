"""Scheduled entry point: python -m app.accounts.cleanup_job.

Does not import app.main, load detector weights or expose a public cleanup route.
The API disables its embedded worker in hosted deployments. Existing durable
deletion requests and their five-minute grace period remain authoritative.
"""
from datetime import datetime, timedelta, timezone
import logging
from uuid import uuid4

from google.cloud import firestore
from app.accounts.deletion import get_deletion_service


class CleanupLease:
    # Must outlast the deployed job's 600-second hard timeout. A killed job can
    # leave a lease until expiry; the next schedule resumes its durable requests.
    def __init__(self, client, clock=None):
        self.client = client
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        self.ref = client.collection("maintenance_locks").document("account_deletion")

    def acquire(self, token):
        @firestore.transactional
        def claim(tx):
            current = self.ref.get(transaction=tx).to_dict() or {}
            now = self.clock()
            if current.get("expires_at", now) > now:
                return False
            tx.set(self.ref, {"token": token, "expires_at": now + timedelta(minutes=20)})
            return True
        return claim(self.client.transaction())

    def release(self, token):
        @firestore.transactional
        def finish(tx):
            current = self.ref.get(transaction=tx).to_dict() or {}
            if current.get("token") == token:
                tx.delete(self.ref)
        finish(self.client.transaction())


def run_once(service=None, lease=None):
    service = service if service is not None else get_deletion_service()
    lease = lease if lease is not None else CleanupLease(service.client)
    token = uuid4().hex
    if not lease.acquire(token):
        logging.info("Another scheduled cleanup owns the lease; skipping.")
        return False
    try:
        service.run_pending()
        return True
    finally:
        lease.release(token)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    try:
        run_once()
    except Exception:
        # Provider details can contain user identifiers. Durable requests remain
        # available for the next run; non-zero exit is visible in job monitoring.
        logging.error("Account cleanup failed; pending requests will be retried.")
        raise SystemExit(1)
