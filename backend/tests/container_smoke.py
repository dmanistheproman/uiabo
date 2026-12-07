"""Run inside the built image without network, credentials or production writes.

docker run --rm --network none --entrypoint python ... /tmp/container_smoke.py
"""
import json
import math
import os
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path.cwd()))
os.environ["CORS_ALLOWED_ORIGINS"] = "https://portal.example.test"
started = time.monotonic()
from unittest.mock import Mock
from app.accounts.cleanup_job import run_once
assert "torch" not in sys.modules, "Cleanup job must not load the image detector"
fake_service, fake_lease = Mock(), Mock()
fake_lease.acquire.return_value = True
assert run_once(fake_service, fake_lease)
fake_service.run_pending.assert_called_once()
fake_lease.release.assert_called_once()
from fastapi.testclient import TestClient
from PIL import Image
from app.main import app
from app.accounts.deletion import get_deletion_service
from app.deepfakeAI_analysis.score_service import score_deepfakeAI


class NoProductionDeletion:
    def run_pending(self):
        pass


app.dependency_overrides[get_deletion_service] = NoProductionDeletion
with TestClient(app) as client:
    assert client.get("/health").json() == {"status": "ok"}
    # Missing auth must stay blocked, even without Firebase credentials.
    for endpoint in ("/analysis/text", "/analysis/deepfakeAI"):
        result = client.post(endpoint, json={"text": "A test claim"})
        assert result.status_code == 401, (endpoint, result.status_code)
    allowed = client.options("/health", headers={"Origin": "https://portal.example.test",
        "Access-Control-Request-Method": "GET"})
    assert allowed.headers["access-control-allow-origin"] == "https://portal.example.test"
    denied = client.options("/health", headers={"Origin": "https://untrusted.example.test",
        "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in denied.headers

# A synthetic image proves model loading/inference, not classification accuracy.
result = score_deepfakeAI(Image.new("RGB", (300, 300), (128, 128, 128)))
assert result["label"] in {"Real", "Fake"}
assert all(math.isfinite(result[k]) and 0 <= result[k] <= 1
           for k in ("confidence", "real_probability", "fake_probability"))
assert abs(result["real_probability"] + result["fake_probability"] - 1) < 1e-5
assert os.getuid() != 0
assert not Path("/srv/uiabo/.env").exists()
assert not list(Path("/srv/uiabo").rglob("*service-account*.json"))
print(json.dumps({"passed": ["offline API/model import", "health", "missing-auth rejection",
    "hosted CORS allow/deny", "CPU image inference", "non-root user", "no bundled credentials", "lightweight cleanup job"],
    "elapsed_seconds": round(time.monotonic() - started, 2)}))
