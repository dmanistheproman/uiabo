"""Run one API worker, using Cloud Run's PORT or 8080 locally."""
import os
from pathlib import Path
import sys

from dotenv import load_dotenv


def main():
    # Optional read-only local mount. Cloud Run injects secrets as environment
    # variables instead; those always take precedence over this file.
    load_dotenv(Path(__file__).resolve().parents[2] / ".env", override=False)
    port = os.environ.get("PORT", "8080")
    if not port.isdecimal() or not 1 <= int(port) <= 65535:
        raise SystemExit("PORT must be an integer between 1 and 65535.")
    # exec forwards stop signals to Uvicorn. One worker avoids duplicate model
    # copies and duplicate account-deletion loops in the same container.
    os.execv(sys.executable, [sys.executable, "-m", "uvicorn", "app.main:app",
        "--host", "0.0.0.0", "--port", port, "--workers", "1",
        "--timeout-graceful-shutdown", "8"])


if __name__ == "__main__":
    main()
