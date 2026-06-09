"""
Object storage abstraction. Switches between local disk and S3/R2 via STORAGE_DRIVER.

Public API:
    save_bytes(key, data, content_type) -> public_url
    delete(key)
    presign_get(key, expires_sec=3600) -> url   (S3 only; local returns public_url)
"""
from __future__ import annotations
import os
from pathlib import Path
from typing import Optional
from app.core.config import settings


# ── Local driver ──────────────────────────────────────────────────────────────
def _local_save(key: str, data: bytes, content_type: Optional[str]) -> str:
    base = Path(settings.UPLOAD_DIR).resolve()
    base.mkdir(parents=True, exist_ok=True)
    dest = base / key
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    # served by FastAPI StaticFiles mount at /uploads
    return f"/uploads/{key}"


def _local_delete(key: str) -> None:
    p = Path(settings.UPLOAD_DIR) / key
    if p.exists():
        p.unlink()


# ── S3 driver (works for AWS S3, Cloudflare R2, MinIO, Backblaze B2) ──────────
_s3_client = None


def _s3():
    global _s3_client
    if _s3_client is None:
        import boto3
        from botocore.client import Config
        _s3_client = boto3.client(
            "s3",
            endpoint_url=settings.S3_ENDPOINT_URL or None,
            aws_access_key_id=settings.S3_ACCESS_KEY,
            aws_secret_access_key=settings.S3_SECRET_KEY,
            region_name=settings.S3_REGION,
            config=Config(signature_version="s3v4"),
        )
    return _s3_client


def _s3_save(key: str, data: bytes, content_type: Optional[str]) -> str:
    extra = {"ContentType": content_type} if content_type else {}
    _s3().put_object(Bucket=settings.S3_BUCKET, Key=key, Body=data, **extra)
    if settings.S3_PUBLIC_BASE_URL:
        return f"{settings.S3_PUBLIC_BASE_URL.rstrip('/')}/{key}"
    # fallback: presigned URL (1h)
    return _s3_presign_get(key, 3600)


def _s3_delete(key: str) -> None:
    _s3().delete_object(Bucket=settings.S3_BUCKET, Key=key)


def _s3_presign_get(key: str, expires_sec: int) -> str:
    return _s3().generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.S3_BUCKET, "Key": key},
        ExpiresIn=expires_sec,
    )


# ── Public API ────────────────────────────────────────────────────────────────
def save_bytes(key: str, data: bytes, content_type: Optional[str] = None) -> str:
    if settings.STORAGE_DRIVER == "s3":
        return _s3_save(key, data, content_type)
    return _local_save(key, data, content_type)


def delete(key: str) -> None:
    if settings.STORAGE_DRIVER == "s3":
        return _s3_delete(key)
    return _local_delete(key)


def presign_get(key: str, expires_sec: int = 3600) -> str:
    if settings.STORAGE_DRIVER == "s3":
        return _s3_presign_get(key, expires_sec)
    return f"/uploads/{key}"
