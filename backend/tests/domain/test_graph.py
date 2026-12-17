import pytest

from app.domain import graph as g
from app.domain.sources import Chunk, filter_refs, normalize, verify_quote


def concept(cid, prereqs=(), weights=None):
    return {
        "id": cid,
        "name": cid.upper(),
        "definition": f"{cid} definition",
        "sourced": True,
        "prerequisite_ids": list(prereqs),
        "prerequisite_weights": weights or {},
    }


# ---- sources -------------------------------------------------------------

CHUNKS = [
    Chunk(id="c1", page=2, char_start=0, char_end=60, text="The gradient points in the\n direction of  steepest ASCENT."),
    Chunk(id="c2", page=3, char_start=0, char_end=20, text="Learning rate scales"),
]


def test_normalize_collapses_whitespace_and_case():
    assert normalize("  A \n b\t\tC ") == "a b c"


def test_verify_quote_accepts_whitespace_and_case_variation():
    assert verify_quote("gradient POINTS in the direction", CHUNKS[0].text)


def test_verify_quote_rejects_fabricated_quote():
    assert not verify_quote("the gradient points downhill", CHUNKS[0].text)


def test_verify_quote_rejects_empty_quote():
    assert not verify_quote("   ", CHUNKS[0].text)


def test_filter_refs_removes_fabricated_and_sets_sourced_false():
    refs = [{"chunk_id": "c1", "quote": "totally invented"}]
    kept, sourced = filter_refs(refs, CHUNKS)
    assert kept == [] and sourced is False


def test_filter_refs_keeps_verified_with_page_from_chunk_not_model():
    refs = [
        {"chunk_id": "c1", "quote": "direction of steepest ascent", "page": 99},
        {"chunk_id": "c2", "quote": "nope"},
        {"chunk_id": "missing", "quote": "x"},
    ]
    kept, sourced = filter_refs(refs, CHUNKS)
    assert sourced is True
    assert [(r["chunk_id"], r["page"]) for r in kept] == [("c1", 2)]


def test_filter_refs_drops_quote_over_240_chars():
    long_chunk = Chunk(id="c9", page=1, char_start=0, char_end=300, text="word " * 60)
    kept, sourced = filter_refs([{"chunk_id": "c9", "quote": "word " * 60}], [long_chunk])
    assert kept == [] and sourced is False


# ---- graph ---------------------------------------------------------------

def test_build_graph_edges_run_prerequisite_to_dependent():
    graph = g.build_graph([concept("a"), concept("b", ["a"])])
    assert list(graph.edges) == [("a", "b")]
    assert graph.nodes["b"]["name"] == "B"


def test_drop_invalid_prerequisites_removes_unknown_and_self_loops():
    cleaned, dropped = g.drop_invalid_prerequisites([concept("a", ["a", "zzz"]), concept("b", ["a"])])
    assert cleaned[0]["prerequisite_ids"] == []
    assert cleaned[1]["prerequisite_ids"] == ["a"]
    assert sorted(dropped) == [("a", "a"), ("a", "zzz")]


def test_build_graph_ignores_unknown_prerequisite():
    graph = g.build_graph([concept("a", ["ghost"])])
    assert graph.number_of_edges() == 0


def test_break_cycles_removes_lowest_weight_edge_and_records_it():
    concepts = [
        concept("a", ["c"], {"c": 0.9}),
        concept("b", ["a"], {"a": 0.2}),
        concept("c", ["b"], {"b": 0.8}),
    ]
    graph = g.build_graph(concepts)
    removed = g.break_cycles(graph)
    assert removed == [("a", "b", 0.2)]
    assert g.nx.is_directed_acyclic_graph(graph)


def test_break_cycles_leaves_acyclic_graph_untouched():
    graph = g.build_graph([concept("a"), concept("b", ["a"])])
    assert g.break_cycles(graph) == []
    assert graph.number_of_edges() == 1


def test_break_cycles_handles_two_cycles():
    concepts = [
        concept("a", ["b"], {"b": 0.1}),
        concept("b", ["a"], {"a": 0.5}),
        concept("c", ["d"], {"d": 0.3}),
        concept("d", ["c"], {"c": 0.4}),
    ]
    graph = g.build_graph(concepts)
    removed = g.break_cycles(graph)
    assert len(removed) == 2
    assert g.nx.is_directed_acyclic_graph(graph)


def test_assign_layers_uses_longest_path_from_roots():
    graph = g.build_graph([
        concept("a"), concept("b", ["a"]), concept("c", ["b"]), concept("d", ["a", "c"]), concept("e"),
    ])
    layers = g.assign_layers(graph)
    assert layers == {"a": 0, "b": 1, "c": 2, "d": 3, "e": 0}
    assert graph.nodes["d"]["layer"] == 3


def test_export_coordinates_and_edges():
    graph = g.build_graph([concept("a"), concept("e"), concept("b", ["a"])])
    g.assign_layers(graph)
    nodes, edges = g.export_nodes_edges(graph, {"a": {"mastery": 0.4}})
    by_id = {n["id"]: n for n in nodes}
    assert (by_id["a"]["x"], by_id["a"]["y"]) == (0, 0)
    assert (by_id["e"]["x"], by_id["e"]["y"]) == (0, 120)
    assert (by_id["b"]["x"], by_id["b"]["y"]) == (260, 0)
    assert by_id["a"]["mastery"] == 0.4 and "mastery" not in by_id["b"]
    assert edges == [{"source": "a", "target": "b"}]


@pytest.mark.parametrize("count", [0, 3, 31])
def test_out_of_range_concept_count_rejected(count):
    with pytest.raises(g.GraphRangeError):
        g.reject_if_out_of_range([concept(f"n{i}") for i in range(count)])


@pytest.mark.parametrize("count", [4, 30])
def test_in_range_concept_count_accepted(count):
    g.reject_if_out_of_range([concept(f"n{i}") for i in range(count)])
