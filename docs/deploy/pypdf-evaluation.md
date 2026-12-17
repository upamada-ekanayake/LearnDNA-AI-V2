# pypdf evaluation (replacing PyMuPDF)

Decision: **replace.** `pdf_child.py` now uses pypdf 7.4.0 (BSD-3-Clause, `pip show pypdf`).
Measured on Windows, Python 3.12, `.venv-clean`, through the existing worker (Job Object 512 MB, 30 s, 60 pages, 2 MB text).

## Compatibility
| Need | pypdf result |
|---|---|
| Open from bytes | `PdfReader(io.BytesIO(data))` works |
| Page count before extraction | `len(reader.pages)` works, so `too_many_pages` is unchanged |
| Per-page text | `page.extract_text()`; a blank page returns `""` (no-text-layer detection works) |
| Password PDF | `is_encrypted` is True and pages raise `FileNotDecryptedError`; child answers `not_a_pdf` |
| Empty-password PDF | pypdf also reports `is_encrypted` True but opens it with `decrypt("")`. MuPDF reported it as not encrypted. Both read it |
| Garbage, truncated, ZIP bytes, empty | raise `PdfStreamError` or `EmptyFileError`; child answers `not_a_pdf` |
| Page-tree loop | pypdf `not_a_pdf`; MuPDF killed its child (`child_failed`) |

Differences: pypdf output has no trailing newline. pypdf logs warnings on stderr for damaged files.

## Quality (pypdf vs PyMuPDF, whitespace-normalised, difflib ratio)
- Test PDFs (3 simple pages): 1.000, 1.000, 1.000.
- Math-like page set (`f(x) = (x - 3)^2`, `x_new = x - lr * g`, headings): 1.000 on all 3 pages, text identical.
- Built-in sample material rendered as a 3-page PDF: 1.000 on all pages. Quote verification (`domain.sources.verify_quote`): 7 of 7 verified with pypdf, 7 of 7 with MuPDF.
- No real-world PDF exists in the repo or in site-packages, so layout-heavy files (columns, tables, scanned math) are NOT measured. Expect pypdf to be weaker than MuPDF there.

## Performance (child wall time including spawn, peak commit reported by the child)
| PDF | pypdf | PyMuPDF |
|---|---|---|
| 1 page | 0.17 s, 51 MB | 0.12 s, 45 MB |
| 20 pages | 0.19 s, 51 MB | 0.14 s, 45 MB |
| 60 pages | 0.20 s, 53 MB | 0.14 s, 47 MB |

Text per 60-page file: 160,340 chars (pypdf) vs 160,400 (MuPDF), 0.04% difference (page-end newlines).

## Pathological files (all under the 10 MB upload limit)
| File | pypdf | PyMuPDF |
|---|---|---|
| 1 MB file, Flate stream of 1 GB spaces | `not_a_pdf` in 0.22 s (pypdf's own decompression cap) | parsed, 2.06 s |
| 3M nested `[` in content stream | ok, 0 chars, 70 MB | child crashed (`child_failed`) |
| 5M `q` operators | ok, 0 chars, 74 MB | child crashed (`child_failed`) |
| 223 KB Flate, 4M text operators | `not_a_pdf` in 0.22 s | ok, 2.55 s |
| 9 MB raw content stream, 1M words | `not_a_pdf` after 2.8 s | ok, 158 MB |
| 9 MB of whitespace | ok, 69 MB | ok, 62 MB |

None approached the 512 MB Job Object or the 30 s timeout, so the limits were not what stopped these files. pypdf failed closed on its own. The existing memory and timeout tests still pass with the new child (`child_targets` fakes do not depend on the parser).
Known cost: a legitimate single page with a very large content stream (about 9 MB raw) is rejected as `not_a_pdf`.

## Result
- `pytest -q` in `backend/`: 562 passed (baseline with PyMuPDF: 560; two new tests for password PDFs and math-like text).
- Test PDFs now come from `tests/services/pdf_factory.py` (hand-written PDF, no library). The worker probe uses a built-in PDF. `pymupdf` is removed from `requirements.txt` and from all code and tests.
- Not verified: AES-encrypted PDFs that need the `cryptography` package (they fail closed as `not_a_pdf`); Linux (RLIMIT_AS path); large real-world documents.
- Alternatives considered: AGPL publication, Artifex commercial licence, pdfminer.six (MIT, not measured; slower and pure Python like pypdf).
