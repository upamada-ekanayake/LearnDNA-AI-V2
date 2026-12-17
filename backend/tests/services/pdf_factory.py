"""Minimal hand-written PDF builder for tests, so no PDF library is needed to make fixtures."""
from __future__ import annotations


def _esc(text: str) -> bytes:
    raw = text.encode("latin-1", "replace")
    return raw.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def build_pdf(pages: list[list[str]], font_size: int = 11) -> bytes:
    """One page per entry; each entry is a list of text lines (empty list = blank page)."""
    n = len(pages)
    objs: list[bytes] = [b"<</Type/Catalog/Pages 2 0 R>>"]
    kids = b" ".join(b"%d 0 R" % (4 + 2 * i) for i in range(n))
    objs.append(b"<</Type/Pages/Kids[" + kids + b"]/Count %d>>" % n)
    objs.append(b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>")
    for i, lines in enumerate(pages):
        ops = b"".join(
            b"BT /F1 %d Tf 40 %d Td (" % (font_size, 760 - 16 * k) + _esc(line) + b") Tj ET\n"
            for k, line in enumerate(lines)
        )
        objs.append(
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents %d 0 R"
            b"/Resources<</Font<</F1 3 0 R>>>>>>" % (5 + 2 * i)
        )
        objs.append(b"<</Length %d>>\nstream\n" % len(ops) + ops + b"endstream")
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)
