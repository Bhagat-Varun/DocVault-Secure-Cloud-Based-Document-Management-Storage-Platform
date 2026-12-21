"""Server-side watermarking for share links.

The original stored object is never touched: callers decrypt into memory, stamp
a copy here and stream that copy to the viewer. Only formats that can really be
stamped are accepted; callers return a clear error for anything else instead
of silently serving an unwatermarked file.
"""

from __future__ import annotations

import io

from PIL import Image, ImageDraw, ImageFont

WATERMARKABLE_TYPES = {"pdf", "jpg", "jpeg", "png", "webp"}
WATERMARKABLE_MIMES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
}
_FONT_SIZES = {"small": 14, "medium": 22, "large": 34}


class WatermarkUnsupported(ValueError):
    """The file type cannot carry a text watermark."""


def is_watermark_supported(file_type: str | None, mime_type: str | None) -> bool:
    return (file_type or "").lower() in WATERMARKABLE_TYPES or (
        mime_type or ""
    ).lower() in WATERMARKABLE_MIMES


def _font(size: int):
    try:
        return ImageFont.truetype("DejaVuSans.ttf", size)
    except OSError:
        return ImageFont.load_default()


def _opacity(value: int) -> float:
    return max(10, min(60, int(value or 25))) / 100


def _font_size(size: str, canvas_width: int = 0) -> int:
    base = _FONT_SIZES.get(size, 22)
    if canvas_width:
        return max(11, min(72, int(base * max(1, canvas_width) / 1000)))
    return base


def apply_watermark(
    data: bytes,
    *,
    file_type: str | None,
    mime_type: str | None,
    text: str,
    style: str,
    opacity: int,
    size: str,
) -> bytes:
    """Return a watermarked copy of ``data`` for a PDF or an image."""

    output = io.BytesIO()
    apply_watermark_stream(
        data,
        output,
        file_type=file_type,
        mime_type=mime_type,
        text=text,
        style=style,
        opacity=opacity,
        size=size,
    )
    return output.getvalue()


def apply_watermark_file(
    source_path: str,
    output_path: str,
    *,
    file_type: str | None,
    mime_type: str | None,
    text: str,
    style: str,
    opacity: int,
    size: str,
) -> None:
    """Stamp from one temporary file into another, keeping memory bounded."""

    apply_watermark_stream(
        source_path,
        output_path,
        file_type=file_type,
        mime_type=mime_type,
        text=text,
        style=style,
        opacity=opacity,
        size=size,
    )


def apply_watermark_stream(
    source,
    output,
    *,
    file_type: str | None,
    mime_type: str | None,
    text: str,
    style: str,
    opacity: int,
    size: str,
) -> None:
    label = (text or "DocVault")[:40]
    kind = (mime_type or "").lower()
    if kind == "application/pdf" or (file_type or "").lower() == "pdf":
        _stamp_pdf(source, output, label, style, opacity, size)
        return
    if kind in WATERMARKABLE_MIMES or (file_type or "").lower() in {
        "jpg",
        "jpeg",
        "png",
        "webp",
    }:
        _stamp_image(source, output, label, kind, style, opacity, size)
        return
    raise WatermarkUnsupported("This file type cannot be watermarked.")


def _stamp_pdf(source, output, text: str, style: str, opacity: int, size: str) -> None:
    try:
        import fitz  # PyMuPDF
    except ImportError as exc:  # pragma: no cover - installed in the image
        raise WatermarkUnsupported("PDF watermarking is unavailable.") from exc

    try:
        if isinstance(source, (bytes, bytearray)):
            document = fitz.open(stream=bytes(source), filetype="pdf")
        elif isinstance(source, io.BytesIO):
            document = fitz.open(stream=source.getvalue(), filetype="pdf")
        else:
            document = fitz.open(source)
    except Exception as exc:
        raise WatermarkUnsupported("The PDF could not be opened.") from exc

    font_size = _font_size(size)
    alpha = _opacity(opacity)
    color = (0.35, 0.35, 0.35)
    try:
        for page in document:
            rect = page.rect
            if style == "center":
                width = fitz.get_text_length(text, fontname="helv", fontsize=font_size)
                point = fitz.Point(
                    rect.width / 2 - width / 2, rect.height / 2 + font_size / 2
                )
                page.insert_text(
                    point,
                    text,
                    fontname="helv",
                    fontsize=font_size,
                    color=color,
                    fill_opacity=alpha,
                    overlay=True,
                )
            else:
                step_x = max(170, int(font_size * len(text) * 0.6) + 60)
                step_y = max(90, font_size * 4)
                rotate = fitz.Matrix(45)
                for y in range(-step_y, int(rect.height) + step_y, step_y):
                    for x in range(-step_x, int(rect.width) + step_x, step_x):
                        point = fitz.Point(x, y)
                        page.insert_text(
                            point,
                            text,
                            fontname="helv",
                            fontsize=font_size,
                            color=color,
                            fill_opacity=alpha,
                            overlay=True,
                            morph=(point, rotate),
                        )
        document.save(output, garbage=4, deflate=True)
    except WatermarkUnsupported:
        raise
    except Exception as exc:
        raise WatermarkUnsupported("The PDF could not be watermarked.") from exc
    finally:
        document.close()


def _stamp_image(
    source,
    output,
    text: str,
    mime_type: str,
    style: str,
    opacity: int,
    size: str,
) -> None:
    try:
        image = Image.open(source)
        image.load()
    except Exception as exc:
        raise WatermarkUnsupported("The image could not be opened.") from exc

    base = image.convert("RGBA")
    width, height = base.size
    font = _font(_font_size(size, width))
    alpha = int(round(_opacity(opacity) * 255))
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)

    if style == "center":
        box = draw.textbbox((0, 0), text, font=font)
        text_width, text_height = box[2] - box[0], box[3] - box[1]
        draw.text(
            ((width - text_width) / 2, (height - text_height) / 2 - box[1]),
            text,
            font=font,
            fill=(0, 0, 0, alpha),
        )
    else:
        text_width = int(draw.textlength(text, font=font))
        step_x = max(150, text_width + 60)
        step_y = max(70, font.size * 3)
        for y in range(-step_y, height + step_y, step_y):
            for x in range(-step_x, width + step_x, step_x):
                draw.text((x, y), text, font=font, fill=(0, 0, 0, alpha))
        layer = layer.rotate(
            45, resample=Image.Resampling.BICUBIC, center=(width / 2, height / 2)
        )

    stamped = Image.alpha_composite(base, layer)
    if mime_type == "image/png":
        stamped.save(output, format="PNG")
    elif mime_type == "image/webp":
        stamped.save(output, format="WEBP", quality=88)
    else:
        stamped.convert("RGB").save(output, format="JPEG", quality=88)
