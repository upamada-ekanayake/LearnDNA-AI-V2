# Dependency license report

Generated 2026-12-17 by `scripts/license_report.py` (standard library only, reads installed metadata and `package-lock.json` and `node_modules/*/package.json`; nothing installed). Raw data: `deliverables/phase08a/license-data.json`. `pip-licenses` is not installed, so Python metadata came from `importlib.metadata`.

Project license: MIT (`LICENSE`). **Conclusion: no GPL, AGPL, SSPL, non-commercial or UNKNOWN license was found. Nothing blocks a public MIT repository.** Items to be aware of are below. This is a metadata check, not legal advice. License text inside `node_modules` was not read; licenses come from package metadata fields.

## Backend (Python)
Production set = what the Docker image installs (`backend/requirements-prod.txt`), checked in a clean venv: 23 packages (including `pip` of the check venv, not shipped by us).

| Package | License |
|---|---|
| fastapi, pydantic, pydantic-settings, pydantic_core, annotated-doc, annotated-types, anyio, h11, typing-inspection | MIT |
| starlette, uvicorn, httpx, httpcore, click, idna, networkx, pypdf, python-dotenv | BSD-3-Clause |
| python-multipart, opentelemetry-api | Apache-2.0 |
| typing_extensions | PSF-2.0 |
| certifi | **MPL-2.0** (weak copyleft, file-level) |

Dev venv `backend/.venv-clean` (60 packages) adds test and audit tools. Flagged by the script: `certifi` (MPL-2.0) and `defusedxml` (PSFL, permissive, a dependency of the audit tooling). None is part of the image.

`certifi` MPL-2.0: it is installed from PyPI, unmodified, not copied into this repository. MPL-2.0 only obliges you to share changes to MPL files you modify. Acceptable for an MIT repo.

## Frontend (npm, `frontend/`)
680 packages in the lockfile: 158 runtime (non-dev) and 522 dev. 103 lockfile entries are not installed on this machine (platform-specific optional packages), so their license came from the lockfile.

Direct runtime dependencies: `next` 15.5.29 MIT, `react` and `react-dom` 19.3.1 MIT, `react-markdown` 10.1.0 MIT, `@xyflow/react` 12.12.1 MIT.

Runtime packages by license: 114 MIT, 15 Apache-2.0, 11 ISC, 2 BSD-3-Clause, 1 0BSD (`tslib`), 1 CC-BY-4.0 (`caniuse-lite`), and 14 that include LGPL-3.0-or-later (see below). Dev packages: 462 MIT, 23 Apache-2.0, 20 ISC, 9 BSD-2-Clause, 2 BSD-3-Clause, 2 BlueOak-1.0.0, 1 each of CC0-1.0, MIT-0, Python-2.0 (`argparse`), MPL-2.0 (`axe-core`).

### Flagged items
| Item | License | Why flagged | Verdict |
|---|---|---|---|
| `@img/sharp-libvips-*` (10 packages), `@img/sharp-win32-*`, `@img/sharp-wasm32` | LGPL-3.0-or-later (libvips, combined with Apache-2.0 / MIT) | Copyleft family. These are **optional** native packages pulled in by `next` for image optimization (`sharp`) | Not copied into the repo; installed per platform from npm, dynamically linked libraries. LGPL permits that. Source search found no `next/image` import in `frontend/src`. OK for an MIT repo. Do not commit `node_modules` or vendor these binaries |
| `axe-core`, `@axe-core/playwright` | MPL-2.0 | Weak copyleft | Dev/test only (accessibility checks), not shipped. OK |
| `caniuse-lite` | CC-BY-4.0 | Data license with attribution | Browser-support data used by build tooling. Attribution is satisfied by the package's own notice. OK |
| `certifi` | MPL-2.0 | see backend | OK |

## E2E (`tests/e2e`)
8 packages, all dev: Playwright (Apache-2.0), `@axe-core/playwright` and `axe-core` (MPL-2.0), TypeScript (Apache-2.0), `@types/node` and `undici-types` (MIT).

## Other assets
- Fonts, icons and images were not scanned by this report. The product uses an original brand mark and a built-in math renderer (per the README). If any third-party image or font was added, confirm its license separately.
- `.kiro/skills` (third-party skills) are git-ignored and not part of the public repo.
- Earlier check: `docs/deploy/license-check.md`. Earlier PyMuPDF (AGPL) was replaced by pypdf (BSD-3-Clause), see `docs/deploy/pypdf-evaluation.md`. Confirm `PyMuPDF`/`fitz` is not in any requirements file: it is absent from `backend/requirements.txt` and `requirements-prod.txt`.

## Re-run
```powershell
backend\.venv-clean\Scripts\python.exe scripts\license_report.py --py-env backend\.venv-clean --node frontend --node tests\e2e
```

