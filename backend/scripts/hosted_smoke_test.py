"""Opt-in live hosted checks using a temporary Firebase identity and synthetic inputs.

Uses provider credits. Never prints keys/tokens, reads existing users' results,
or spends an existing user's allowance. Removes this test identity's data.
"""
import argparse
import base64
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import time
from uuid import uuid4

from dotenv import dotenv_values, load_dotenv
from firebase_admin import auth, credentials, firestore, initialize_app, storage
from google.cloud.firestore_v1.base_query import FieldFilter
from PIL import Image, ImageDraw, ImageFont
import requests

ROOT = Path(__file__).resolve().parents[2]
HOST = "https://uiabo-backend-ur4e5qdefq-as.a.run.app"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    load_dotenv(ROOT / ".env", override=False)
    config = dotenv_values(ROOT / ".env")
    mobile = dotenv_values(ROOT / "mobile/.env")
    app = initialize_app(credentials.Certificate(config["GOOGLE_APPLICATION_CREDENTIALS"]),
        {"projectId": "uiabo-69497", "storageBucket": "uiabo-69497.firebasestorage.app"}, name="hosted-smoke")
    db = firestore.client(app)
    uid = "hosted-smoke-" + uuid4().hex
    results = []
    report = {"host": HOST, "temporary_test_uid": uid, "checks": {}, "cleanup_complete": False}
    session = requests.Session()
    args.report.parent.mkdir(parents=True, exist_ok=True)

    def save():
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    def check(name, method, path, **kwargs):
        started = time.monotonic()
        try:
            response = session.request(method, HOST + path, timeout=(15, 270), **kwargs)
            entry = {"http_status": response.status_code, "seconds": round(time.monotonic() - started, 2)}
            if response.status_code >= 400:
                try:
                    detail = response.json().get("detail", {})
                    entry["error_code"] = detail.get("error_code", "HTTP_ERROR") if isinstance(detail, dict) else "HTTP_ERROR"
                except Exception:
                    entry["error_code"] = "HTTP_ERROR"
                entry["passed"] = False
                report["checks"][name] = entry
                print(name, json.dumps(entry), flush=True)
                save()
                return None
            entry["passed"] = True
            if response.headers.get("content-type", "").startswith("image/"):
                entry["bytes"] = len(response.content)
                body = response.content
            else:
                body = response.json() if response.content else {}
                if isinstance(body, dict):
                    if body.get("result_id"):
                        results.append(body["result_id"])
                    for key in ("processing_status", "safety_status", "role", "provider"):
                        if key in body:
                            entry[key] = body[key]
            report["checks"][name] = entry
            print(name, json.dumps(entry), flush=True)
            save()
            return body
        except Exception as exc:
            report["checks"][name] = {"passed": False, "error_type": type(exc).__name__,
                                     "seconds": round(time.monotonic() - started, 2)}
            print(name, "failed:", type(exc).__name__, flush=True)
            save()
            return None

    try:
        auth.create_user(uid=uid, email=f"{uid}@example.invalid", email_verified=True,
                         display_name="Hosted deployment test", app=app)
        custom = auth.create_custom_token(uid, app=app).decode()
        response = requests.post("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken",
            params={"key": mobile["EXPO_PUBLIC_FIREBASE_API_KEY"]},
            json={"token": custom, "returnSecureToken": True}, timeout=30)
        if response.status_code != 200:
            raise RuntimeError("Temporary Firebase sign-in failed")
        session.headers["Authorization"] = "Bearer " + response.json()["idToken"]
        if not check("create_profile", "PUT", "/account/me", json={"name": "Hosted deployment test"}):
            return
        check("free_profile_allowance", "GET", "/account/me")
        if not check("demo_premium_upgrade", "POST", "/account/demo-payment", json={"confirm_demo": True}):
            return
        check("premium_profile_allowance", "GET", "/account/me")
        fixture = Image.new("RGB", (1000, 420), "white")
        draw = ImageDraw.Draw(fixture)
        font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 40)
        draw.text((30, 30), "UIABO deployment test", fill="black", font=font)
        draw.text((30, 110), "Singapore is in Southeast Asia.", fill="black", font=font)
        draw.ellipse((400, 210, 580, 390), fill="red")
        buffer = BytesIO()
        fixture.save(buffer, format="PNG")
        image_bytes = buffer.getvalue()
        check("ocr", "POST", "/analysis/ocr", json={"image_base64": base64.b64encode(image_bytes).decode()})
        for name, link in [("safe_link", "https://example.com/"),
                           ("malware_test_link", "http://testsafebrowsing.appspot.com/s/malware.html")]:
            check(name, "POST", "/analysis/link-safety", json={"url": link}, headers={"Idempotency-Key": str(uuid4())})
        check("text_analysis", "POST", "/analysis/text", json={"text": "Singapore is a country in Southeast Asia."},
              headers={"Idempotency-Key": str(uuid4())})
        for name, endpoint, data in [("deepfake", "/analysis/deepfakeAI", {}),
                ("image_context", "/analysis/image-context", {"caption": "Singapore is in Southeast Asia."})]:
            body = check(name, "POST", endpoint, data=data,
                files={"image": ("synthetic-test.png", image_bytes, "image/png")},
                headers={"Idempotency-Key": str(uuid4())})
            if body and body.get("saved_image"):
                check(name + "_saved_image", "GET", f"/analysis/results/{body['result_id']}/image")
        check("saved_results", "GET", "/analysis/results")
        check("final_allowance", "GET", "/account/me")
        if results:
            check("report_result", "POST", f"/analysis/results/{results[0]}/report",
                  json={"reason": "other", "detail": "Temporary deployment connectivity test; remove after test."})
    except Exception as exc:
        report["setup_error_type"] = type(exc).__name__
        print("Hosted setup failed:", type(exc).__name__, flush=True)
    finally:
        # Only our generated identity and its exact hashed storage prefix.
        prefix = f"analysis-images/{sha256(uid.encode()).hexdigest()}/"
        try:
            bucket = storage.bucket(app=app)
            for blob in bucket.list_blobs(prefix=prefix):
                blob.delete(if_generation_match=blob.generation)
            for collection in ("analysis_results", "pipeline_runs", "result_reports", "feedback"):
                for doc in db.collection(collection).where(filter=FieldFilter("user_id", "==", uid)).stream():
                    if collection == "analysis_results":
                        db.collection("pipeline_runs").document(doc.id).delete()
                    doc.reference.delete()
            for collection in ("users", "usage_allowances", "analysis_locks", "demo_payments", "account_deletions"):
                db.collection(collection).document(uid).delete()
            try:
                auth.delete_user(uid, app=app)
            except auth.UserNotFoundError:
                pass
            report["cleanup_complete"] = True
        except Exception as exc:
            report["cleanup_error_type"] = type(exc).__name__
        save()
        print("Temporary test data removed:", report["cleanup_complete"], flush=True)


if __name__ == "__main__":
    main()
