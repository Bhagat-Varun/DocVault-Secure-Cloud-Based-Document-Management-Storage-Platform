"""Unit tests for shared.security cryptography, tokens, and password policy."""

from __future__ import annotations

import base64
import json

from shared.security import (
    create_access_token,
    decode_access_token,
    hash_otp,
    hash_password,
    hash_token,
    password_policy_errors,
    verify_password,
)


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def test_scrypt_password_hashing_and_salting() -> None:
    pw = "CorrectHorse!Battery99"
    h1 = hash_password(pw)
    h2 = hash_password(pw)
    assert h1.startswith("scrypt$")
    assert h1 != h2  # unique random salt per hash
    assert verify_password(pw, h1) is True
    assert verify_password("WrongPassword!123", h1) is False
    assert verify_password(pw, None) is False
    assert verify_password(pw, "malformed-hash") is False


def test_password_policy_enforces_complexity_and_length() -> None:
    assert password_policy_errors("ValidPass!2026") == []
    assert any("12 characters" in e for e in password_policy_errors("Ab1!short"))
    assert any("200 characters" in e for e in password_policy_errors("Aa1!" + "x" * 200))
    assert any("uppercase" in e for e in password_policy_errors("lowercase123!"))
    assert any("lowercase" in e for e in password_policy_errors("UPPERCASE123!"))
    assert any("number" in e for e in password_policy_errors("NoNumbersHere!"))
    assert any("special" in e for e in password_policy_errors("NoSpecialChars123"))


def test_jwt_roundtrip_and_tamper_rejection() -> None:
    token = create_access_token(user_id=42, session_id=99, ttl_minutes=10)
    payload = decode_access_token(token)
    assert payload is not None
    assert payload["sub"] == "42"
    assert payload["sid"] == 99

    # Tamper with payload
    header, body, sig = token.split(".")
    tampered_body = _b64url(
        json.dumps({"iss": "docvault-user-api", "sub": "1", "sid": 99, "exp": 9999999999}).encode()
    )
    assert decode_access_token(f"{header}.{tampered_body}.{sig}") is None

    # Reject alg=none
    none_header = _b64url(json.dumps({"alg": "none", "typ": "JWT"}).encode())
    assert decode_access_token(f"{none_header}.{body}.") is None

    # Reject expired token
    expired = create_access_token(user_id=42, session_id=99, ttl_minutes=-1)
    assert decode_access_token(expired) is None


def test_otp_and_token_hashing() -> None:
    assert hash_otp("User@Example.com", "123456") == hash_otp("user@example.com", "123456")
    assert hash_otp("a@example.com", "123456") != hash_otp("b@example.com", "123456")
    digest = hash_token("sample-session-token")
    assert len(digest) == 64
    assert digest == hash_token("sample-session-token")
