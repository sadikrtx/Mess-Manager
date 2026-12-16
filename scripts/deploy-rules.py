#!/usr/bin/env python3
"""Deploy firestore.rules via Firebase Rules REST API.

firebase-tools fails here with HTTP 409 on release update, so this creates a
new ruleset and PATCHes the existing cloud.firestore release to point at it.
Stdlib + openssl only. Never prints the token or private key.
"""
import base64, json, os, subprocess, sys, tempfile, time
import urllib.request, urllib.error, urllib.parse

PROJECT = os.environ.get("FIREBASE_PROJECT", "mess-manager-test")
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
        "iat": now, "exp": now + 3600,
    }).encode())
    signing_input = f"{header}.{claims}".encode()
    with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False) as f:
        f.write(sa["private_key"])
        key_path = f.name
    try:
        sig = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", key_path],
            input=signing_input, capture_output=True, check=True).stdout
    finally:
        os.unlink(key_path)
    jwt = signing_input.decode() + "." + b64url(sig)
    body = urllib.parse.urlencode({
        "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
        "assertion": jwt,
    }).encode()
    req = urllib.request.Request("https://oauth2.googleapis.com/token", data=body)
    with urllib.request.urlopen(req) as r:
        return json.load(r)["access_token"]


def api(token: str, method: str, url: str, payload: dict):
    req = urllib.request.Request(
        url, method=method, data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {token}",
                 "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def main() -> int:
    sa = json.load(open(CRED))
    token = access_token(sa)
    content = open(RULES).read()
    base = f"https://firebaserules.googleapis.com/v1/projects/{PROJECT}"

    status, resp = api(token, "POST", f"{base}/rulesets",
                       {"source": {"files": [{"name": "firestore.rules",
                                               "content": content}]}})
    if status not in (200, 201) or "name" not in resp:
        print(f"FAIL create ruleset: HTTP {status} {json.dumps(resp)[:500]}")
        return 1
    ruleset = resp["name"]
    print(f"Created ruleset {ruleset}")

    release = f"projects/{PROJECT}/releases/cloud.firestore"
    status, resp = api(token, "PATCH",
                       f"{base}/releases/cloud.firestore?updateMask=rulesetName",
                       {"release": {"name": release, "rulesetName": ruleset}})
    if status == 404:
        status, resp = api(token, "POST", f"{base}/releases",
                           {"name": release, "rulesetName": ruleset})
    if status not in (200, 201):
        print(f"FAIL update release: HTTP {status} {json.dumps(resp)[:500]}")
        return 1
    print(f"SUCCESS rules live: {release} -> {ruleset}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
