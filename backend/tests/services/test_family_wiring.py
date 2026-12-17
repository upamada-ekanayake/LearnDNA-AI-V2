"""Services depend on the Family interface, not on the gradient descent module."""
import ast
from pathlib import Path

from app.domain.families import get_family
from app.services import families

SERVICES = Path(__file__).resolve().parents[2] / "app" / "services"
FORBIDDEN_IMPORTS = {"app.domain.problems", "app.domain.demo"}
FORBIDDEN_LITERALS = ("gd_quadratic", "update_rule")


def imported_modules(path: Path) -> set[str]:
    out = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8-sig"))):
        if isinstance(node, ast.ImportFrom) and node.module:
            out.add(node.module)
            out.update(f"{node.module}.{a.name}" for a in node.names)
        elif isinstance(node, ast.Import):
            out.update(a.name for a in node.names)
    return out


def test_no_service_imports_the_gradient_descent_problem_module():
    offenders = {p.name: sorted(imported_modules(p) & FORBIDDEN_IMPORTS) for p in SERVICES.glob("*.py")}
    assert {k: v for k, v in offenders.items() if v} == {}


def test_no_service_hardcodes_the_gradient_descent_template_or_target():
    offenders = [p.name for p in SERVICES.glob("*.py")
                 if any(lit in p.read_text(encoding="utf-8-sig") for lit in FORBIDDEN_LITERALS)]
    assert offenders == []


def test_analyzer_is_injected_so_analyze_returns_claims():
    fam = get_family("gradient_descent")
    out = fam.analyze({"c": 3, "x0": 5, "lr": 0.1}, "The derivative is 4, so x_new = 5 - 0.1 * 4 = 4.6.",
                      {"derivative": 4, "operation": "subtract", "result": 4.6}, None)
    assert {c.name for c in out["claims"]} >= {"derivative", "operation", "result"}
    assert out["pattern"] is None and out["weights"]


def test_default_catalog_for_sessions_without_a_mapping():
    class Rec:
        catalog_id = None

    assert families.catalog_id_of(Rec()) == "gradient_descent"
    Rec.catalog_id = "probability"
    assert families.catalog_id_of(Rec()) == "probability"
