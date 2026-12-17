"""Composition of diagnostic families for the use cases.

The domain families cannot import the ai layer, so the claim analyzer is injected here once. Services resolve the
family and catalog of a session through `resolve`; nothing else in `services` names a concrete family.
"""
from __future__ import annotations

from typing import Any, Mapping, Optional

from app.ai.reasoning import analyze as gradient_descent_analyze
from app.domain.families import Family, all_families, find_family, get_family
from app.domain.families import gradient_descent as _gd

DEFAULT_CATALOG_ID = "gradient_descent"  # sessions without a mapping, such as demo and sample sessions

_gd.FAMILY.configure_analyzer(gradient_descent_analyze)


def catalog_id_of(record: Any) -> str:
    return getattr(record, "catalog_id", None) or DEFAULT_CATALOG_ID


def resolve(sessions, catalogs, session_id: str) -> Optional[tuple[Family, Mapping[str, Any]]]:
    """The (family, catalog) of the session, or None when either is not loaded."""
    record = sessions.get(session_id)
    cid = catalog_id_of(record)
    family, catalog = find_family(cid), catalogs.get(cid)
    if family is None or catalog is None:
        return None
    return family, catalog


__all__ = ["DEFAULT_CATALOG_ID", "Family", "all_families", "catalog_id_of", "find_family", "get_family", "resolve"]
