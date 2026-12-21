"""Unit and security tests for document-service encryption, uploads, and headers."""

from __future__ import annotations

import io
import zipfile
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import filetypes, storage
from app.main import app
from app.routers.documents import effective_status
from shared.config import Settings
from shared.database import get_db
from shared.security import utcnow


class _DummySession:
    def execute(self, _stmt):
        return 1


def test_aes_gcm_seal_open_and_cross_user_isolation(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        storage,
        "settings",
        Settings(document_encryption_key="test-master-encryption-key-material", storage_backend="local"),
    )
    plaintext = b"Confidential DocVault PDF payload"
    ciphertext, iv = storage.seal("USR_ALICE", "DOC_1", plaintext)
    assert ciphertext != plaintext
    assert len(iv) == 12
    assert storage.open_sealed("USR_ALICE", "DOC_1", ciphertext, iv) == plaintext

    # Wrong user key or wrong document AAD must fail decryption.
    with pytest.raises(storage.StorageUnavailable):
        storage.open_sealed("USR_BOB", "DOC_1", ciphertext, iv)
    with pytest.raises(storage.StorageUnavailable):
        storage.open_sealed("USR_ALICE", "DOC_2", ciphertext, iv)
    with pytest.raises(storage.StorageUnavailable):
        storage.open_sealed("USR_ALICE", "DOC_1", ciphertext[:-1] + b"\x00", iv)


def test_local_storage_blocks_path_traversal_and_versions(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(
        storage,
        "settings",
        Settings(
            document_encryption_key="test-master-encryption-key-material",
            storage_backend="local",
            document_local_dir=str(tmp_path),
        ),
    )
    with pytest.raises(storage.StorageUnavailable):
        storage._local_path("../../etc/passwd")

    key = storage.object_key("USR_1", "DOC_1")
    v1 = storage.put_object(key, b"cipher-v1")
    v2 = storage.put_object(key, b"cipher-v2")
    assert v1 != v2
    assert storage.get_object(key) == b"cipher-v2"
    assert storage.get_object(key, version_id=v1) == b"cipher-v1"


def test_filetype_magic_byte_spoofing_rejected() -> None:
    assert filetypes.detect(b"%PDF-1.7\n...", "statement.pdf") == ("pdf", "application/pdf")

    # Executable MZ payload masquerading as PDF must be rejected.
    with pytest.raises(HTTPException) as exc:
        filetypes.detect(b"MZ\x90\x00\x03\x00\x00\x00\x04\x00", "invoice.pdf")
    assert exc.value.status_code == 415

    # Plain ZIP masquerading as DOCX must be rejected.
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("random.txt", "not office")
    with pytest.raises(HTTPException) as exc_zip:
        filetypes.detect(buf.getvalue(), "contract.docx")
    assert exc_zip.value.status_code == 415

    # Real minimal DOCX container accepted.
    docx_buf = io.BytesIO()
    with zipfile.ZipFile(docx_buf, "w") as zf:
        zf.writestr("word/document.xml", "<w:document/>")
    ftype, mime = filetypes.detect(docx_buf.getvalue(), "contract.docx")
    assert ftype == "docx"
    assert "wordprocessingml.document" in mime


def test_effective_expiry_status() -> None:
    today = utcnow().date()
    assert effective_status(today - timedelta(days=1), "valid") == "expired"
    assert effective_status(today + timedelta(days=10), "valid") == "expiring"
    assert effective_status(today + timedelta(days=60), "valid") == "valid"


def test_document_api_security_headers_and_auth() -> None:
    app.dependency_overrides[get_db] = lambda: _DummySession()
    try:
        client = TestClient(app)
        res = client.get("/api/documents")
        assert res.status_code == 401
        assert res.headers["X-Frame-Options"] == "DENY"
        assert res.headers["X-Content-Type-Options"] == "nosniff"
        assert res.headers["Cache-Control"] == "no-store"
    finally:
        app.dependency_overrides.clear()
