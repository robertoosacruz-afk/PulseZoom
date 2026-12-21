# Launcher Box rate limits through the public URL (keyed on first X-Forwarded-For IP) and one-time captcha tokens.
# WARNING: locks this IP out of /launcher-r/login and default-password for 10 minutes. Run LAST, with -n 0.
import os

import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
PUB = f"{BASE_URL}/api/launcher/company_1"
RAPI = f"{BASE_URL}/api/launcher-r"


def captcha():
    return requests.get(f"{PUB}/download").json()["captcha"]


def test_captcha_single_use_and_pw_rate_limit():
    c = captcha()
    body = {"prefix": "TST", "a": c["a"], "b": c["b"], "answer": c["a"] + c["b"], "token": c["token"]}
    r1 = requests.post(f"{PUB}/default-password", json=body)
    assert r1.status_code == 200 and r1.json()["password"], r1.text
    r2 = requests.post(f"{PUB}/default-password", json=body)
    assert r2.status_code == 400 and "Conta já usada" in r2.json()["detail"], r2.text
    codes = []
    for _ in range(6):
        c = captcha()
        codes.append(requests.post(f"{PUB}/default-password", json={"prefix": "TST", "a": c["a"], "b": c["b"], "answer": 0, "token": c["token"]}).status_code)
    print("pw codes (after 2 calls):", codes)
    assert 429 in codes, codes
    assert codes.index(429) == 3, codes  # 6th call overall


def test_login_rate_limit():
    codes = [requests.post(f"{RAPI}/login", json={"company": "company_1", "username": "zz_nobody_ratelimit", "password": "bad12"}).status_code
             for _ in range(12)]
    print("login codes:", codes)
    assert codes[:10] == [401] * 10, codes
    assert codes[10] == 429, codes
