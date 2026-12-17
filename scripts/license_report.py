"""Dependency license report (standard library only). Reads installed package metadata; installs nothing.

  backend\\.venv-clean\\Scripts\\python.exe scripts\\license_report.py --py-env tmp\\venv-prod --py-env backend\\.venv-clean --node frontend --node tests\\e2e

Prints JSON with, per ecosystem, every package and its license, and the packages flagged for review.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys
from importlib import metadata

PERMISSIVE = re.compile(r"\b(MIT|BSD|Apache|ISC|PSF|Python-2\.0|0BSD|Unlicense|CC0|BlueOak|Zlib|CC-BY-4\.0|HPND|MIT-0|Python Software Foundation)\b", re.I)
COPYLEFT = re.compile(r"(AGPL|\bGPL|LGPL|MPL|EPL|CDDL|SSPL|CC-BY-NC|Commons Clause|proprietary)", re.I)


def py_license(dist) -> str:
    md = dist.metadata
    expr = md.get("License-Expression")
    if expr:
        return expr.strip()
    lic = (md.get("License") or "").strip()
    if lic and len(lic) < 80 and "\n" not in lic and lic.upper() != "UNKNOWN":
        return lic
    cls = [c.split("::")[-1].strip() for c in md.get_all("Classifier") or [] if c.startswith("License ::")]
    if cls:
        return "; ".join(cls)
    if lic:
        first = lic.strip().splitlines()[0][:60]
        return f"(from license text) {first}"
    return "UNKNOWN"


def py_report(env_dir: str):
    site = glob.glob(os.path.join(env_dir, "Lib", "site-packages")) + glob.glob(os.path.join(env_dir, "lib", "python*", "site-packages"))
    out = []
    for dist in metadata.distributions(path=site):
        out.append({"name": dist.metadata["Name"], "version": dist.version, "license": py_license(dist)})
    out.sort(key=lambda d: d["name"].lower())
    return out


def node_lic(pkg: dict) -> str:
    lic = pkg.get("license")
    if isinstance(lic, dict):
        lic = lic.get("type")
    if not lic and pkg.get("licenses"):
        lic = " OR ".join(str(x.get("type", x)) if isinstance(x, dict) else str(x) for x in pkg["licenses"])
    return str(lic).strip() if lic else "UNKNOWN"


def node_report(project: str):
    lock = os.path.join(project, "package-lock.json")
    nm = os.path.join(project, "node_modules")
    with open(lock, encoding="utf-8") as fh:
        packages = json.load(fh).get("packages", {})
    out = []
    for path, info in packages.items():
        if not path:
            continue
        name = path.split("node_modules/")[-1]
        pj = os.path.join(project, path, "package.json")
        lic = None
        if os.path.isfile(pj):
            try:
                with open(pj, encoding="utf-8") as fh:
                    lic = node_lic(json.load(fh))
            except ValueError:
                lic = None
        if not lic:
            lic = str(info.get("license") or "UNKNOWN")
        out.append({"name": name, "version": info.get("version", ""), "license": lic,
                    "dev": bool(info.get("dev")), "optional": bool(info.get("optional")), "installed": os.path.isdir(os.path.join(project, path))})
    out.sort(key=lambda d: d["name"].lower())
    return out


def flag(lic: str) -> bool:
    return bool(COPYLEFT.search(lic)) or lic.startswith("UNKNOWN") or lic.startswith("(from license text)") or not PERMISSIVE.search(lic)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--py-env", action="append", default=[])
    ap.add_argument("--node", action="append", default=[])
    a = ap.parse_args()
    result = {}
    for env in a.py_env:
        pk = py_report(env)
        result["python:" + env] = {"packages": pk, "flagged": [p for p in pk if flag(p["license"])]}
    for proj in a.node:
        pk = node_report(proj)
        result["node:" + proj] = {"packages": pk, "flagged": [p for p in pk if flag(p["license"])]}
    json.dump(result, sys.stdout, indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
