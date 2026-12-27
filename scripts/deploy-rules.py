#!/usr/bin/env python3
"""Deploy and verify firestore.rules via Firebase Rules REST API.

firebase-tools fails here with HTTP 409 on release update, so this creates a
new ruleset, PATCHes (or creates) the cloud.firestore release to point at it,
and performs a live GET read-back to confirm the active ruleset matches.
Stdlib + openssl only. Never prints the token or private key.
"""
import base64
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

PROJECT = os.environ.get("FIREBASE_PROJECT", "mess-manager-test")
RAW_DATABASE = os.environ.get("FIREBASE_DATABASE", "").strip()
DATABASE = "" if RAW_DATABASE in ("", "(default)") else RAW_DATABASE
CRED = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "/tmp/service-account.json")
RULES = os.environ.get("RULES_FILE", "firestore.rules")


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def access_token(sa: dict) -> str:
    now = int(time.time())
    header = b64url(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
    claims = b64url(json.dumps({
        "iss": sa["client_email"],
        "scope": "https://www.googleapis.com/auth/cloud-platform",
        "aud": "https://oauth2.googleapis.com/token",
        "iat": now,
        "exp": now + 3600,
    }).encode())
    signing_input = f"{header}.{claims}".encode()
    with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False) as f:
        f.write(sa["private_key"])
        key_path = f.name
    try:
        sig = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", key_path],
            input=signing_input,
            capture_output=True,
            check=True,
        ).stdout
    finally:
        os.unlink(key_path)
    jwt = signing_input.decode() + "." + b64url(sig)
    body = urllib.parse.urlencode({
        "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
        "assertion": jwt,
    }).encode()
    req = urllib.request.Request("https://oauth2.googleapis.com/token", data=body)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)["access_token"]


def parse_body(raw: bytes) -> dict:
    if not raw:
        return {}
    text = raw.decode("utf-8", errors="replace")
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else {"value": parsed}
    except json.JSONDecodeError:
        return {"raw": text[:500]}


def api(token: str, method: str, url: str, payload: dict | None = None):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Authorization": f"Bearer {token}"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, method=method, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, parse_body(r.read())
    except urllib.error.HTTPError as e:
        return e.code, parse_body(e.read())


def main() -> int:
    if not os.path.isfile(RULES):
        print(f"FAIL rules file not found: {RULES}")
        return 1
    if not os.path.isfile(CRED):
        print(f"FAIL credentials file not found: {CRED}")
        return 1

    with open(CRED, encoding="utf-8") as cf:
        sa = json.load(cf)
    sa_project = str(sa.get("project_id", "")).strip()
    if sa_project and sa_project != PROJECT:
        print(f"FAIL service account project_id ({sa_project}) != FIREBASE_PROJECT ({PROJECT})")
        return 1
    with open(RULES, encoding="utf-8") as rf:
        content = rf.read()
    if "sadikrtx3060@gmail.com" not in content:
        print("FAIL firestore.rules missing hardcoded Super Admin allowlist (sadikrtx3060@gmail.com)")
        return 1

    source_bytes = len(content.encode("utf-8"))
    print(f"Deploying {RULES} ({source_bytes} bytes source) to project {PROJECT} (db={DATABASE or '(default)'})")

    token = access_token(sa)
    base = f"https://firebaserules.googleapis.com/v1/projects/{PROJECT}"

    status, resp = api(
        token,
        "POST",
        f"{base}/rulesets",
        {"source": {"files": [{"name": "firestore.rules", "content": content}]}},
    )
    if status not in (200, 201) or "name" not in resp:
        print(f"FAIL create ruleset: HTTP {status} {json.dumps(resp)[:500]}")
        return 1
    ruleset = resp["name"]
    print(f"Created ruleset {ruleset}")

    release_id = f"cloud.firestore/{DATABASE}" if DATABASE else "cloud.firestore"
    release_name = f"projects/{PROJECT}/releases/{release_id}"
    release_url = f"{base}/releases/{release_id}"

    status, resp = api(
        token,
        "PATCH",
        f"{release_url}?updateMask=rulesetName",
        {"release": {"name": release_name, "rulesetName": ruleset}},
    )
    if status == 404:
        status, resp = api(
            token,
            "POST",
            f"{base}/releases",
            {"name": release_name, "rulesetName": ruleset},
        )
    if status not in (200, 201):
        print(f"FAIL update release: HTTP {status} {json.dumps(resp)[:500]}")
        return 1

    verify_status, verify_resp = api(token, "GET", release_url)
    live_ruleset = verify_resp.get("rulesetName") if isinstance(verify_resp, dict) else None
    update_time = verify_resp.get("updateTime") if isinstance(verify_resp, dict) else None
    if verify_status != 200 or live_ruleset != ruleset:
        print(
            f"FAIL verify live release: HTTP {verify_status} "
            f"expected={ruleset} actual={live_ruleset} body={json.dumps(verify_resp)[:300]}"
        )
        return 1

    print(f"SUCCESS rules verified live: {release_name} -> {live_ruleset} (updateTime={update_time})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
