"""Liveness only: never spends API credits or writes to Firebase."""
import os
from urllib.request import urlopen

with urlopen(f"http://127.0.0.1:{os.environ.get('PORT', '8080')}/health", timeout=4) as response:
    if response.status != 200:
        raise SystemExit(1)
