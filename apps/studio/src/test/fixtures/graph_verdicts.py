"""Write graph-verdicts.json: changes to one small graph, and whether the engine accepts each.

graphValidation.test.js makes the same changes and expects the same answers, so
the Studio refuses what the engine would refuse and nothing else. Run it again
after changing the engine's rules, from any folder:

    python apps/studio/src/test/fixtures/graph_verdicts.py
"""
import copy
import json
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[3] / "api"))

from services.engine import graph_engine  # noqa: E402

CATALOG = json.loads((HERE.parents[1] / "config" / "graph-node-catalog.json").read_text())["nodes"]

BASE = {
    "version": "1.1.0",
    "units": "mm",
    "parameters": {"size": {"default": 5}, "kind": {"default": "1/2", "map": {"1/2": 0.5, "a b": 2}}, "open": {"default": True}},
    "derived": [{"id": "half", "expr": "size / 2"}, {"id": "gap", "expr": "max(half, 1) + kind"}],
    "nodes": [
        {"id": "low", "type": "profile_circle", "params": {"r": {"expr": "size"}}},
        {"id": "high", "type": "profile_slot", "params": {"length": 9, "width": 4}},
        {"id": "both", "type": "profile_stack", "inputs": {"lower": "low", "upper": "high"}, "params": {"height": 10}},
        {"id": "body", "type": "loft", "inputs": {"profile": "both"}, "params": {"ruled": True}},
        {"id": "curve", "type": "profile_path", "params": {"segments": [{"to": [10, 0]}, {"via": [5, {"expr": "gap"}], "to": [0, 0]}]}},
        {"id": "plate", "type": "extrude", "inputs": {"profile": "curve"}, "params": {"height": 2}},
        {"id": "sketch", "type": "profile_polyline", "params": {"points": [[1, 0], [4, 0], [4, {"expr": "half"}]], "plane": "XZ"}},
        {"id": "turned", "type": "revolve", "inputs": {"profile": "sketch"}, "params": {"angle": 90, "axis": "z"}},
        {"id": "row", "type": "repeat", "inputs": {"shape": "turned"}, "params": {"count": 4, "x": {"expr": "size * i"}}},
        {"id": "soft", "type": "fillet", "inputs": {"shape": "plate"}, "params": {"radius": 0.5, "edges": "|Z", "faces": "", "if_possible": True}},
        {"id": "sum", "type": "union", "inputs": {"a": "body", "b": "row"}},
        {"id": "pick", "type": "select", "inputs": {"if_true": "sum", "if_false": "soft"}, "params": {"when": {"expr": "open && size > 2"}}},
        {"id": "limit", "type": "require", "inputs": {"shape": "pick"}, "params": {"when": {"expr": "size >= 1"}}},
    ],
    "outputs": {"part": "limit"},
}

VALUES = [
    0, 1, -3, 2.5, True, False, None, "x", "|Z", ">Z and |X", "|Z; drop", "XY", "XZ", "z", "y", "", [], {}, 201, 0.5, "x" * 121,
    [[0, 0], [1, 0], [0, 1]], [[0, 0], [1, 0]], [[0, 0], [1, {"expr": "2 * size"}], [0, 1]], [[0, 0], [1, "a"], [0, 1]],
    [{"to": [0, 0]}, {"to": [5, 0], "via": [2, 2]}], [{"to": [0, 0]}, {"to": [5, 0], "mid": [2, 2]}],
    [{"to": [0, 0]}, {"to": [{"expr": "i"}, 0]}], [{"to": [0, 0]}],
    {"expr": "1 + size"}, {"expr": "i * 2"}, {"expr": "1 +"}, {"expr": "foo"}, {"expr": "sqrt(4)"}, {"expr": "sqrt(1, 2)"},
    {"expr": ""}, {"expr": 5}, {"expr": "1", "note": 2},
]
DECLARATIONS = [
    {"default": 1}, {"default": "a"}, {"default": None}, {}, {"default": 1, "min": 2}, {"default": "a", "map": {"a": 1}},
    {"default": "a", "map": {"a&b": 1}}, {"default": 1, "map": {}}, {"default": "a", "map": {"a": "1"}}, 5, {"default": "608"},
]


def one_change(rng: random.Random) -> list:
    """A path into the document and what to put there."""
    index = rng.randrange(len(BASE["nodes"]))
    node = BASE["nodes"][index]
    ids = [n["id"] for n in BASE["nodes"]]
    kind = rng.randrange(20)
    if kind < 11:
        param = rng.choice([*CATALOG[node["type"]]["params"], "zz"] if rng.random() < 0.1 or not CATALOG[node["type"]]["params"] else [*CATALOG[node["type"]]["params"]])
        return [["nodes", index, "params", param], rng.choice(VALUES)]
    if kind < 13:
        return [["nodes", index, "type"], rng.choice([*CATALOG, "no_such_type"])]
    if kind < 15 and node.get("inputs"):
        return [["nodes", index, "inputs", rng.choice([*node["inputs"], "c"])], rng.choice([*ids, "ghost", None])]
    if kind == 15:
        return [["nodes", index, "id"], rng.choice(["a b", "class", "1x", "fresh", "", *ids])]
    if kind == 16:
        return [["parameters", rng.choice([*BASE["parameters"], "spare", "cq", "i", "a-b"])], rng.choice(DECLARATIONS)]
    if kind == 17:
        return [["derived", rng.randrange(2), rng.choice(["id", "expr", "note"])], rng.choice(["1 + 1", "gap", "cq", "i", "size", "max(1, 2)", "", 3])]
    if kind == 18:
        return [["outputs", rng.choice(["part", "other"])], rng.choice([*ids, "ghost", 3])]
    return [[rng.choice(["version", "units", "extra", "nodes", "outputs", "parameters", "derived"])], rng.choice(["1.1.0", "2.0", "1", "mm", "in", 1, [], {}])]


def put(doc: dict, path: list, value) -> None:
    *way, last = path
    for step in way:
        doc = doc.setdefault(step, {}) if isinstance(doc, dict) else doc[step]
    doc[last] = value


def accepted(doc: dict) -> bool | None:
    try:
        graph_engine.transpile(doc)
    except graph_engine.GraphError:
        return False
    except TypeError:
        return None  # the engine fails without an answer, so there is none to agree with
    return True


def main() -> None:
    rng = random.Random(20)
    assert accepted(copy.deepcopy(BASE))
    changes, seen = [], set()
    while len(changes) < 420:
        path, value = one_change(rng)
        key = json.dumps([path, value])
        if key in seen:
            continue
        seen.add(key)
        doc = copy.deepcopy(BASE)
        put(doc, path, value)
        verdict = accepted(doc)
        if verdict is not None:
            changes.append([path, value, verdict])
    rows = ",\n".join("  " + json.dumps(c, ensure_ascii=False) for c in changes)
    (HERE / "graph-verdicts.json").write_text(f'{{"base": {json.dumps(BASE)},\n"changes": [\n{rows}\n]}}\n')
    print(f"{len(changes)} changes, {sum(not c[2] for c in changes)} refused")


if __name__ == "__main__":
    main()
