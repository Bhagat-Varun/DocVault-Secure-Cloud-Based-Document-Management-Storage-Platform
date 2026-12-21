"""Content-based file type detection for the document service.

The browser-supplied content type and filename are hints only: uploads are
classified from their bytes so a renamed executable can never masquerade as a
PDF, and so Office containers are told apart from plain ZIP files.

The returned ``file_type`` is the short extension used by the UI and
``mime_type`` is the exact type stored with the document, which the inline
preview endpoint sends back so browsers and the viewer can pick the right
renderer.
"""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fastapi import HTTPException, status

# ---------------------------------------------------------------------------
# Registry
# ---------------------------------------------------------------------------

# extension -> (file_type, mime type)
OFFICE_EXTENSIONS: dict[str, tuple[str, str]] = {
    "docx": (
        "docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
    "docm": (
        "docm",
        "application/vnd.ms-word.document.macroEnabled.12",
    ),
    "xlsx": (
        "xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ),
    "xlsm": (
        "xlsm",
        "application/vnd.ms-excel.sheet.macroEnabled.12",
    ),
    "pptx": (
        "pptx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ),
    "pptm": (
        "pptm",
        "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
    ),
    "ppsx": (
        "ppsx",
        "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
    ),
    "doc": ("doc", "application/msword"),
    "xls": ("xls", "application/vnd.ms-excel"),
    "ppt": ("ppt", "application/vnd.ms-powerpoint"),
}

IMAGE_EXTENSIONS: dict[str, tuple[str, str]] = {
    "jpg": ("jpg", "image/jpeg"),
    "jpeg": ("jpg", "image/jpeg"),
    "png": ("png", "image/png"),
    "webp": ("webp", "image/webp"),
    "gif": ("gif", "image/gif"),
    "bmp": ("bmp", "image/bmp"),
    "tif": ("tif", "image/tiff"),
    "tiff": ("tif", "image/tiff"),
    "svg": ("svg", "image/svg+xml"),
    "avif": ("avif", "image/avif"),
    "ico": ("ico", "image/x-icon"),
}

SPREADSHEET_TEXT_EXTENSIONS: dict[str, tuple[str, str]] = {
    "csv": ("csv", "text/csv"),
    "tsv": ("tsv", "text/tab-separated-values"),
}

AUDIO_EXTENSIONS: dict[str, tuple[str, str]] = {
    "mp3": ("mp3", "audio/mpeg"),
    "wav": ("wav", "audio/wav"),
    "ogg": ("ogg", "audio/ogg"),
    "oga": ("ogg", "audio/ogg"),
    "flac": ("flac", "audio/flac"),
    "m4a": ("m4a", "audio/mp4"),
    "aac": ("aac", "audio/aac"),
}

VIDEO_EXTENSIONS: dict[str, tuple[str, str]] = {
    "mp4": ("mp4", "video/mp4"),
    "m4v": ("m4v", "video/mp4"),
    "webm": ("webm", "video/webm"),
    "mov": ("mov", "video/quicktime"),
}

# Plain text families. ``file_type`` stays the extension so the preview can
# choose a syntax highlighter and show the right badge.
TEXT_MIME_BY_EXTENSION: dict[str, str] = {
    "md": "text/markdown",
    "markdown": "text/markdown",
    "json": "application/json",
    "jsonc": "application/json",
    "ipynb": "application/json",
    "xml": "application/xml",
    "yaml": "application/yaml",
    "yml": "application/yaml",
    "toml": "application/toml",
    "ini": "text/plain",
    "cfg": "text/plain",
    "conf": "text/plain",
    "env": "text/plain",
    "properties": "text/plain",
    "log": "text/plain",
    "txt": "text/plain",
    "text": "text/plain",
    "rst": "text/plain",
    "tex": "text/plain",
    "sql": "text/plain",
    "py": "text/x-python",
    "pyw": "text/x-python",
    "js": "text/javascript",
    "mjs": "text/javascript",
    "cjs": "text/javascript",
    "jsx": "text/javascript",
    "ts": "text/typescript",
    "tsx": "text/typescript",
    "java": "text/x-java",
    "kt": "text/x-kotlin",
    "kts": "text/x-kotlin",
    "c": "text/x-c",
    "h": "text/x-c",
    "cpp": "text/x-c++",
    "cc": "text/x-c++",
    "hpp": "text/x-c++",
    "cs": "text/x-csharp",
    "go": "text/x-go",
    "rs": "text/x-rust",
    "rb": "text/x-ruby",
    "php": "text/x-php",
    "swift": "text/x-swift",
    "scala": "text/x-scala",
    "sh": "text/x-sh",
    "bash": "text/x-sh",
    "zsh": "text/x-sh",
    "ps1": "text/x-powershell",
    "bat": "text/x-batch",
    "cmd": "text/x-batch",
    "html": "text/html",
    "htm": "text/html",
    "css": "text/css",
    "scss": "text/css",
    "less": "text/css",
    "vue": "text/plain",
    "svelte": "text/plain",
    "gradle": "text/plain",
    "dockerfile": "text/plain",
    "makefile": "text/plain",
    "gitignore": "text/plain",
    "editorconfig": "text/plain",
    "lock": "text/plain",
    "diff": "text/plain",
    "patch": "text/plain",
    "http": "text/plain",
    "graphql": "text/plain",
    "gql": "text/plain",
    "proto": "text/plain",
    "tf": "text/plain",
    "hcl": "text/plain",
    "pl": "text/plain",
    "lua": "text/plain",
    "r": "text/plain",
    "dart": "text/plain",
}

# Files without a suffix that are still plain text.
TEXT_NAMES = {
    "dockerfile",
    "makefile",
    "jenkinsfile",
    "procfile",
    "gemfile",
    "rakefile",
    "vagrantfile",
    "brewfile",
    "readme",
    "license",
    "changelog",
    "authors",
    "notice",
    ".env",
    ".gitignore",
    ".gitattributes",
    ".dockerignore",
    ".editorconfig",
    ".npmrc",
    ".babelrc",
    ".eslintrc",
}

_ZIP_MAGIC = b"PK\x03\x04"
_OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"

_SUPPORTED_HUMAN = (
    "PDF, Word, Excel, PowerPoint, images, CSV/TSV, plain text, Markdown, "
    "JSON, XML, YAML, source code, audio and video"
)

_UNSUPPORTED_DETAIL = f"Only {_SUPPORTED_HUMAN} files can be uploaded."


def supported_extensions() -> list[str]:
    """Extensions advertised in the UI and accepted by the API."""

    extensions = set(OFFICE_EXTENSIONS) | set(IMAGE_EXTENSIONS)
    extensions |= set(SPREADSHEET_TEXT_EXTENSIONS) | set(AUDIO_EXTENSIONS)
    extensions |= set(VIDEO_EXTENSIONS) | set(TEXT_MIME_BY_EXTENSION)
    return sorted(extensions | {"pdf"})


def _unsupported(detail: str = _UNSUPPORTED_DETAIL) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail=detail
    )


def _extension(filename: str) -> str:
    name = Path(filename.replace("\\", "/")).name.lower()
    if name in TEXT_NAMES:
        return name.lstrip(".")
    suffix = Path(name).suffix.lower().lstrip(".")
    return suffix


def _zip_container_type(data: bytes) -> tuple[str, str] | None:
    """Classify an OOXML package by the entries it contains."""

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = set(archive.namelist())
    except (zipfile.BadZipFile, ValueError, OSError):
        return None

    if "word/document.xml" in names:
        return OFFICE_EXTENSIONS["docx"]
    if "xl/workbook.xml" in names:
        return OFFICE_EXTENSIONS["xlsx"]
    if "ppt/presentation.xml" in names:
        return OFFICE_EXTENSIONS["pptx"]
    return None


def _looks_like_text(data: bytes) -> bool:
    if not data:
        return False
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        # UTF-16 documents are text even though they contain NUL bytes.
        return True

    sample = data[:65536]
    if b"\x00" in sample:
        return False
    try:
        sample.decode("utf-8")
        return True
    except UnicodeDecodeError:
        pass

    # UTF-8 may be cut mid-sequence in the sample; a strict decode of the whole
    # payload above already succeeded/failed, so allow legacy 8-bit encodings
    # only when the control-character density is negligible.
    control = sum(
        1
        for byte in sample
        if byte < 32 and byte not in (9, 10, 11, 12, 13) or byte == 127
    )
    return control / len(sample) < 0.002


def _svg_type(data: bytes) -> tuple[str, str] | None:
    head = data[:2048].lstrip()
    if head.startswith(b"<?xml"):
        closing = head.find(b"?>")
        head = head[closing + 2 :].lstrip() if closing >= 0 else head
    lowered = head[:64].lower()
    if lowered.startswith(b"<svg") or b"<svg" in head[:512].lower():
        return IMAGE_EXTENSIONS["svg"]
    return None


def detect(data: bytes, filename: str) -> tuple[str, str]:
    """Return ``(file_type, mime_type)`` for an upload or raise HTTP 415."""

    extension = _extension(filename)

    # PDF
    if data.startswith(b"%PDF-"):
        return "pdf", "application/pdf"

    # Bitmap images
    if data.startswith(b"\xff\xd8\xff"):
        return IMAGE_EXTENSIONS["jpg"]
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return IMAGE_EXTENSIONS["png"]
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return IMAGE_EXTENSIONS["webp"]
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return IMAGE_EXTENSIONS["gif"]
    if data[:2] == b"BM" and len(data) > 14:
        return IMAGE_EXTENSIONS["bmp"]
    if data[:4] in (b"II*\x00", b"MM\x00*"):
        return IMAGE_EXTENSIONS["tif"]
    if data[:4] == b"\x00\x00\x01\x00":
        return IMAGE_EXTENSIONS["ico"]

    # SVG is text, so classify it before the generic text fallback.
    if extension == "svg" or data[:5].lower() in (b"<svg ", b"<svg>"):
        svg = _svg_type(data)
        if svg is not None:
            return svg

    # Audio / video containers
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return AUDIO_EXTENSIONS["wav"]
    if data.startswith(b"ID3") or data[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return AUDIO_EXTENSIONS["mp3"]
    if data.startswith(b"OggS"):
        return AUDIO_EXTENSIONS["ogg"]
    if data.startswith(b"fLaC"):
        return AUDIO_EXTENSIONS["flac"]
    if data[4:8] == b"ftyp":
        brand = data[8:12].lower()
        if brand in (b"avif", b"avis"):
            return IMAGE_EXTENSIONS["avif"]
        if brand in (b"qt  ", b"moov"):
            return VIDEO_EXTENSIONS["mov"]
        if brand.startswith(b"m4a") or brand in (b"m4b ", b"m4p "):
            return AUDIO_EXTENSIONS["m4a"]
        return VIDEO_EXTENSIONS["mp4"]
    if data.startswith(b"\x1aE\xdf\xa3"):
        return VIDEO_EXTENSIONS["webm"]

    # Office containers
    if data.startswith(_ZIP_MAGIC):
        container = _zip_container_type(data)
        if container is not None:
            return container
        raise _unsupported(
            "That ZIP or Office file could not be recognised. Re-save it as DOCX, XLSX or PPTX."
        )

    if data.startswith(_OLE_MAGIC):
        legacy = {
            "doc": OFFICE_EXTENSIONS["doc"],
            "xls": OFFICE_EXTENSIONS["xls"],
            "ppt": OFFICE_EXTENSIONS["ppt"],
        }.get(extension)
        if legacy is not None:
            return legacy
        raise _unsupported(
            "That legacy Office file could not be identified. Save it as DOCX, XLSX or PPTX."
        )

    # Text-based formats
    if extension in SPREADSHEET_TEXT_EXTENSIONS and _looks_like_text(data):
        return SPREADSHEET_TEXT_EXTENSIONS[extension]

    if extension in TEXT_MIME_BY_EXTENSION and _looks_like_text(data):
        return extension, TEXT_MIME_BY_EXTENSION[extension]

    if _looks_like_text(data):
        # Unknown suffix but legitimate text: keep it browsable rather than
        # rejecting a perfectly readable .conf/.log-style file.
        if extension in AUDIO_EXTENSIONS or extension in VIDEO_EXTENSIONS:
            raise _unsupported()
        return (extension or "txt")[:20], TEXT_MIME_BY_EXTENSION.get(
            extension, "text/plain"
        )

    if extension in IMAGE_EXTENSIONS or extension in OFFICE_EXTENSIONS:
        raise _unsupported(
            "The file contents do not match its extension. Upload a real document, image or text file."
        )
    if extension in AUDIO_EXTENSIONS or extension in VIDEO_EXTENSIONS:
        raise _unsupported("That media file is not in a format the browser can play.")

    raise _unsupported()


def is_previewable(file_type: str | None, mime_type: str | None) -> bool:
    return bool(file_type or mime_type)


def preview_kind(file_type: str | None, mime_type: str | None) -> str:
    """Coarse capability hint shared with API consumers."""

    mime = (mime_type or "").lower()
    ext = (file_type or "").lower()
    if mime == "application/pdf" or ext == "pdf":
        return "document"
    if mime.startswith("image/"):
        return "image"
    if mime.startswith("audio/"):
        return "audio"
    if mime.startswith("video/"):
        return "video"
    if "officedocument" in mime or mime.startswith("application/vnd.ms-") or mime in (
        "application/msword",
        "application/vnd.ms-excel",
        "application/vnd.ms-powerpoint",
    ):
        return "office"
    if mime in ("text/csv", "text/tab-separated-values"):
        return "spreadsheet"
    if mime.startswith("text/") or mime in (
        "application/json",
        "application/xml",
        "application/yaml",
        "application/toml",
    ):
        return "text"
    return "unknown"


__all__ = [
    "OFFICE_EXTENSIONS",
    "IMAGE_EXTENSIONS",
    "AUDIO_EXTENSIONS",
    "VIDEO_EXTENSIONS",
    "TEXT_MIME_BY_EXTENSION",
    "detect",
    "is_previewable",
    "preview_kind",
    "supported_extensions",
]
