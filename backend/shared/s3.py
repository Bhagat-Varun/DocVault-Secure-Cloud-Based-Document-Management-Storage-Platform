"""Shared S3 client and encryption parameters.

One cached client per process (creating a boto3 client per call was slow and
leaked connection pools). Credentials come from the ECS task role; static keys
are only honoured for local development.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from .config import settings


class S3NotConfigured(RuntimeError):
    """Bucket or SDK missing."""


@lru_cache(maxsize=1)
def client() -> Any:
    if not settings.s3_bucket:
        raise S3NotConfigured("S3_BUCKET is not set.")
    try:
        import boto3
        from botocore.config import Config
    except ImportError as exc:  # pragma: no cover - image installs boto3
        raise S3NotConfigured("boto3 is not installed.") from exc

    kwargs: dict[str, Any] = {
        "service_name": "s3",
        "region_name": settings.s3_region,
        "config": Config(
            retries={"max_attempts": 4, "mode": "standard"},
            connect_timeout=5,
            read_timeout=30,
            signature_version="s3v4",
        ),
    }
    if settings.aws_access_key_id and settings.aws_secret_access_key:
        kwargs["aws_access_key_id"] = settings.aws_access_key_id
        kwargs["aws_secret_access_key"] = settings.aws_secret_access_key
    return boto3.client(**kwargs)


def put_params() -> dict[str, Any]:
    """Server-side encryption arguments for every PutObject."""

    if settings.s3_kms_key_id:
        return {
            "ServerSideEncryption": "aws:kms",
            "SSEKMSKeyId": settings.s3_kms_key_id,
            "BucketKeyEnabled": True,
        }
    return {"ServerSideEncryption": "AES256"}


put_args = put_params
