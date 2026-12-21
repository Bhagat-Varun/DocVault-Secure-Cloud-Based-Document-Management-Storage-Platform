"""Readable-text extraction for Office documents, using only the stdlib.

The browser renders PDFs, images, media and plain text on its own. Office
files have no native browser renderer, so this module opens the OOXML package
and returns the document's words — enough for a fast, searchable preview
without shipping a 30 MB layout engine or calling an external converter.

Formatting, images and exact layout are intentionally not reproduced; the
original is always one click away.
"""

from __future__ import annotations

import io
import re
import zipfile
from xml.etree import ElementTree

MAX_TEXT_CHARS = 2_000_000

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

_NS_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"


class ExtractionError(ValueError):
    """The upload is not an Office package this module understands."""


def _read(archive: zipfile.ZipFile, name: str) -> bytes | None:
    try:
        return archive.read(name)
    except KeyError:
        return None


def _xml(data: bytes | None) -> ElementTree.Element | None:
    if not data:
        return None
    try:
        # Python 3 stdlib Expat disables external DTD/entity resolution by default.
        return ElementTree.fromstring(data)  # nosec B314  # noqa: S314
    except ElementTree.ParseError:
        return None


def _clip(text: str) -> tuple[str, bool]:
    collapsed = re.sub(r"\n{4,}", "\n\n\n", text.replace("\r\n", "\n")).strip()
    if len(collapsed) > MAX_TEXT_CHARS:
        return collapsed[:MAX_TEXT_CHARS], True
    return collapsed, False


# ---------------------------------------------------------------------------
# DOCX
# ---------------------------------------------------------------------------


def _docx_text(archive: zipfile.ZipFile) -> str:
    root = _xml(_read(archive, "word/document.xml"))
    if root is None:
        raise ExtractionError("This Word file is missing its document body.")

    lines: list[str] = []
    # Iterate top-level paragraphs in document order, including table cells.
    for paragraph in root.iter(f"{_W}p"):
        parts: list[str] = []
        for node in paragraph.iter():
            if node.tag == f"{_W}t" and node.text:
                parts.append(node.text)
            elif node.tag == f"{_W}tab":
                parts.append("\t")
            elif node.tag in (f"{_W}br", f"{_W}cr"):
                parts.append("\n")
        line = "".join(parts).strip()
        lines.append(line)
    return "\n\n".join(line for line in lines if line)


# ---------------------------------------------------------------------------
# XLSX
# ---------------------------------------------------------------------------


def _shared_strings(archive: zipfile.ZipFile) -> list[str]:
    root = _xml(_read(archive, "xl/sharedStrings.xml"))
    if root is None:
        return []
    values: list[str] = []
    for item in root.iter(f"{_S}si"):
        values.append("".join(node.text or "" for node in item.iter(f"{_S}t")))
    return values


def _column_index(reference: str) -> int:
    letters = re.match(r"([A-Z]+)", reference or "")
    if not letters:
        return 0
    index = 0
    for char in letters.group(1):
        index = index * 26 + (ord(char) - 64)
    return max(0, index - 1)


def _sheet_paths(archive: zipfile.ZipFile) -> list[tuple[str, str]]:
    workbook = _xml(_read(archive, "xl/workbook.xml"))
    rels = _xml(_read(archive, "xl/_rels/workbook.xml.rels"))
    if workbook is None:
        raise ExtractionError("This Excel file is missing its workbook.")

    targets: dict[str, str] = {}
    if rels is not None:
        for rel in rels.iter(f"{_NS_REL}Relationship"):
            target = rel.get("Target") or ""
            if target.startswith("/"):
                target = target.lstrip("/")
            elif not target.startswith("xl/"):
                target = f"xl/{target}"
            targets[rel.get("Id") or ""] = target

    sheets: list[tuple[str, str]] = []
    for sheet in workbook.iter(f"{_S}sheet"):
        name = sheet.get("name") or f"Sheet {len(sheets) + 1}"
        path = targets.get(sheet.get(f"{_R}id") or "", "")
        if path:
            sheets.append((name, path))

    if not sheets:
        for name in sorted(archive.namelist()):
            if name.startswith("xl/worksheets/") and name.endswith(".xml"):
                sheets.append((name.rsplit("/", 1)[-1], name))
    return sheets


def _xlsx_text(archive: zipfile.ZipFile) -> str:
    shared = _shared_strings(archive)
    chunks: list[str] = []
    for name, path in _sheet_paths(archive):
        root = _xml(_read(archive, path))
        if root is None:
            continue
        rows: list[str] = []
        for row in root.iter(f"{_S}row"):
            values: dict[int, str] = {}
            for cell in row.iter(f"{_S}c"):
                column = _column_index(cell.get("r") or "")
                kind = cell.get("t")
                value = ""
                if kind == "s":
                    raw = cell.find(f"{_S}v")
                    if raw is not None and raw.text and raw.text.isdigit():
                        index = int(raw.text)
                        if index < len(shared):
                            value = shared[index]
                elif kind == "inlineStr":
                    value = "".join(
                        node.text or "" for node in cell.iter(f"{_S}t")
                    )
                else:
                    raw = cell.find(f"{_S}v")
                    value = raw.text if raw is not None and raw.text else ""
                if value:
                    values[column] = value.strip()
            if values:
                width = max(values) + 1
                cells = [values.get(index, "") for index in range(width)]
                rows.append("\t".join(cells).rstrip())
            if len(rows) >= 5000:
                rows.append("… sheet truncated …")
                break
        if rows:
            chunks.append(f"### {name}\n" + "\n".join(rows))
    return "\n\n".join(chunks)


# ---------------------------------------------------------------------------
# PPTX
# ---------------------------------------------------------------------------


def _slide_number(name: str) -> int:
    match = re.search(r"slide(\d+)\.xml$", name)
    return int(match.group(1)) if match else 0


def _pptx_text(archive: zipfile.ZipFile) -> str:
    slides = sorted(
        (
            name
            for name in archive.namelist()
            if re.fullmatch(r"ppt/slides/slide\d+\.xml", name)
        ),
        key=_slide_number,
    )
    if not slides:
        raise ExtractionError("This PowerPoint file has no slides.")

    chunks: list[str] = []
    for index, name in enumerate(slides, start=1):
        root = _xml(_read(archive, name))
        if root is None:
            continue
        lines: list[str] = []
        for paragraph in root.iter(f"{_A}p"):
            text = "".join(
                node.text or "" for node in paragraph.iter(f"{_A}t")
            ).strip()
            if text:
                lines.append(text)
        if lines:
            chunks.append(f"### Slide {index}\n" + "\n".join(lines))
    return "\n\n".join(chunks)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def extract_office_text(data: bytes, file_type: str | None) -> tuple[str, bool]:
    """Return ``(text, truncated)`` for a DOCX, XLSX or PPTX upload."""

    if not data.startswith(b"PK\x03\x04"):
        raise ExtractionError(
            "Legacy Office files cannot be previewed. Download the original to open it."
        )

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = set(archive.namelist())
            if "word/document.xml" in names:
                text = _docx_text(archive)
            elif "xl/workbook.xml" in names:
                text = _xlsx_text(archive)
            elif any(name.startswith("ppt/slides/slide") for name in names):
                text = _pptx_text(archive)
            else:
                raise ExtractionError("This Office package has no readable content.")
    except zipfile.BadZipFile as exc:
        raise ExtractionError("This Office file could not be opened.") from exc

    clipped, truncated = _clip(text)
    if not clipped.strip():
        raise ExtractionError(
            "This document contains no extractable text (it may be image-only). Download the original to view it."
        )
    return clipped, truncated


__all__ = ["ExtractionError", "extract_office_text"]
