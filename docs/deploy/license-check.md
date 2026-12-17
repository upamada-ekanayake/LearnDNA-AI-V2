# Dependency licence check for an MIT release
This is an engineering summary, not legal advice. Licences come from installed package metadata (`License-Expression`, classifiers or `license` field), not from reading each LICENSE file.

## Verdict
**Compatible with MIT.** No GPL, AGPL, SSPL or unknown-licence package is installed. `LICENSE` (MIT, 2026, Upamada Ekanayake) was created.

## PyMuPDF
Not installed in `backend\.venv-clean` (checked with `importlib.metadata` over all distributions) and not imported anywhere under `backend/app`, `backend/tests`, `tests/e2e` or `scripts`. `backend/requirements.txt` pins `pypdf==7.4.0` (BSD-3-Clause).

## Python (`backend\.venv-clean`, 60 distributions)
Command: `backend\.venv-clean\Scripts\python.exe` with `importlib.metadata` over every installed distribution.
Direct runtime requirements (`backend/requirements.txt`):
| Package | Licence |
|---|---|
| fastapi 0.165.0 | MIT |
| uvicorn 0.54.0 | BSD-3-Clause |
| pydantic 2.14.4 / pydantic-settings 2.16.4 | MIT |
| python-multipart 0.0.34 | Apache-2.0 |
| pypdf 7.4.0 | BSD-3-Clause |
| networkx 3.7 | BSD-3-Clause |
| httpx 0.28.1 | BSD |
| pytest 9.2.0 (dev) | MIT |
| pytest-asyncio 1.5.0 (dev) | Apache-2.0 |

Other installed packages are MIT, BSD, Apache-2.0, PSF, ISC-style, plus:
- `certifi` 2026.11.20: MPL-2.0 (file-level weak copyleft, used unmodified as a dependency; fine).
- `numpy`: BSD-3-Clause plus 0BSD, MIT, Zlib, CC0 (bundled components).
- `pip-audit` and its dependencies (Apache-2.0, MIT, BSD, `defusedxml` PSF): audit tooling, not in `requirements.txt`. `onnxruntime`, `flatbuffers`, `protobuf`, `numpy`, `psutil` are left from earlier experiments and are also not in `requirements.txt`. A fresh install from `requirements.txt` will not include them.
No Python package reported an unknown licence.

## Node: `frontend/node_modules` (547 packages with a licence field)
Direct dependencies (all read from each `package.json`):
MIT: next 15.5.29, react 19.3.1, react-dom 19.3.1, @xyflow/react 12.12.1, react-markdown 10.1.0, tailwindcss 3.4.19, postcss 8.5.35, autoprefixer 10.7.1, eslint 9.39.5, eslint-config-next 15.5.29, @eslint/eslintrc, vitest 4.1.12, jsdom 26.1.0, @vitejs/plugin-react 4.7.0, @testing-library/react 16.3.3, jest-dom 6.9.1, user-event 14.6.15, @types/node, @types/react, @types/react-dom.
Apache-2.0: typescript 5.9.3.

Transitive counts by licence: MIT 479, Apache-2.0 23, ISC 24, BSD-2-Clause 9, BSD-3-Clause 4, MIT-0 1, 0BSD 1, CC0-1.0 1, BlueOak-1.0.0 1, Python-2.0 1 (`argparse`), MPL-2.0 1 (`axe-core`, dev tooling), CC-BY-4.0 1 (`caniuse-lite`, data), Apache-2.0 AND LGPL-3.0-or-later 1.

Flagged for review:
- `@img/sharp-win32-x64` 0.35.6 (`Apache-2.0 AND LGPL-3.0-or-later`). This is the prebuilt libvips binary that Next.js pulls in as an optional dependency for image optimisation. It is not a direct dependency, is not committed (`node_modules` is ignored), and is installed per user from npm, so MIT for this repository is not affected. The app does not use `next/image` optimisation. If you ever ship a bundled Docker image or installer containing it, keep the LGPL notice and allow replacement of the library.

## Node: `tests/e2e/node_modules` (8 packages)
@playwright/test 1.66.0 (Apache-2.0), @axe-core/playwright 4.14.1 (MPL-2.0, test-only), typescript 5.9.3 (Apache-2.0), @types/node (MIT). Counts: MIT 2, Apache-2.0 4, MPL-2.0 2. No flags.

## Not verified
- Licence text files were not read; only metadata fields.
- Packages with a licence field but a wrong declaration would not be detected.
- Only the Windows `sharp` binary was present. Other platforms install `@img/sharp-*` variants with the same libvips licence.
