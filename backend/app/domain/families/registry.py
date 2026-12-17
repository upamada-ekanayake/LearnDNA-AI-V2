"""Family registry. Families are loaded lazily by module so an absent optional family is simply unavailable."""
from __future__ import annotations

import importlib
from typing import Optional

from app.domain.families.base import Family

# catalog id -> (module, attribute holding the family instance)
_BUILTIN = {
    "gradient_descent": ("app.domain.families.gradient_descent", "FAMILY"),
    "probability": ("app.domain.families.probability", "FAMILY"),
}
_REGISTERED: dict[str, Family] = {}


def register(family: Family) -> None:
    _REGISTERED[family.id] = family


def _load(catalog_id: str) -> Optional[Family]:
    if catalog_id in _REGISTERED:
        return _REGISTERED[catalog_id]
    spec = _BUILTIN.get(catalog_id)
    if spec is None:
        return None
    try:
        module = importlib.import_module(spec[0])
    except ModuleNotFoundError as exc:
        if exc.name == spec[0]:  # the optional family module does not exist yet
            return None
        raise
    family = getattr(module, spec[1], None)
    if family is not None:
        _REGISTERED[catalog_id] = family
    return family


def find_family(catalog_id: Optional[str]) -> Optional[Family]:
    return _load(catalog_id) if catalog_id else None


def get_family(catalog_id: str) -> Family:
    family = find_family(catalog_id)
    if family is None:
        raise KeyError(f"no family registered for catalog {catalog_id!r}")
    return family


def all_families() -> list[Family]:
    return [f for f in (_load(cid) for cid in _BUILTIN) if f is not None]
