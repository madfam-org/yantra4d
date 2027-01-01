"""Public sound graphs supply strike coordinates, never inferred CAD dimensions."""

import hashlib
import json
import zipfile
from importlib import import_module

import pytest

playing = import_module("scripts.dev.instrument_playing")


def shell():
    return {
        "law": "metal-shell",
        "colour": "bell",
        "attributes": {"length_mm": 64, "grip_mm": 10},
        "motion": {"kind": "meridian", "profile_mm": [[r, 0] for r in range(65)]},
    }


def test_invalid_profiles_and_film_radii():
    assert playing.coordinate(shell())["grip"] == 10
    for radius in [0, -1, float("nan"), float("inf")]:
        with pytest.raises(ValueError, match="radius"):
            playing.coordinate({"law": "kettle", "attributes": {"radius_mm": radius}})
    changed = shell()
    changed["attributes"]["grip_mm"] = 64
    with pytest.raises(ValueError, match="grip"):
        playing.coordinate(changed)
    changed = shell()
    changed["motion"]["profile_mm"][24][1] = 100
    with pytest.raises(ValueError, match="meridian length"):
        playing.coordinate(changed)
    changed = shell()
    changed["motion"]["profile_mm"].pop()
    with pytest.raises(ValueError, match="profile"):
        playing.coordinate(changed)


def course():
    parts = [{"id": "first"}, {"id": "second"}]
    actuator = {"kind": "pluck", "sustain": False, "hardness": 0.46, "contact": 0.791}
    ports = [{"node": "first", "sources": [0, 1], "controls": {}}]
    contacts, spans, nodes = [], [], []
    for index, part in enumerate(parts):
        ends = [[index, 0, 0], [index, 100, 0]]
        contacts.append({"ends_mm": ends})
        spans.append({"id": part["id"], "ends": ends})
        system = {
            "law": "string",
            "node": part["id"],
            "attributes": {},
            "motion": {
                "kind": "wire",
                "action": "pluck",
                "contact": index,
                "start_mm": ends[0],
            },
        }
        nodes.append({"id": f"element_{index}", "params": {"system": system}})
    nodes.extend(
        [
            {"params": {"actuator": actuator}},
            {"params": {"ports": ports}},
            {"params": {"structure": {"contacts": contacts}}},
        ]
    )
    position = {
        "primary": "first",
        "resonators": ["first", "second"],
        "controls": {},
        "spans": spans,
    }
    graph = {"nodes": nodes, "meta": {"licence": "MIT", "notice": "Fixture notice"}}
    inspection = {
        "parts": parts,
        "positions": [position],
        "instrument": {"sound": "test"},
    }
    return graph, inspection


def test_mute_requires_a_named_gesture_independent_of_sustain():
    graph, inspection = course()
    graph["nodes"][2]["params"]["actuator"]["sustain"] = True
    gestures = [{"name": "short"}, {"name": "unmute"}]
    graph["nodes"].append({"params": {"response": {"gestures": gestures}}})
    assert "declaresMute" not in playing.extract(graph, inspection)
    gestures.append({"name": "mute"})
    row = playing.extract(graph, inspection)
    assert row["declaresMute"] is True
    assert row["sustain"] is True


def test_course_requires_exact_span_order_and_endpoints():
    graph, inspection = course()
    assert playing.extract(graph, inspection)["course"] == 0.791
    spans = inspection["positions"][0]["spans"]
    spans.reverse()
    with pytest.raises(ValueError, match="String order"):
        playing.extract(graph, inspection)
    spans.reverse()
    spans[0]["ends"] = [[0, 30, 0], [0, 100, 0]]
    with pytest.raises(ValueError, match="endpoints"):
        playing.extract(graph, inspection)


def test_course_never_assumes_a_shared_pluck_after_an_override():
    graph, inspection = course()
    first = inspection["positions"][0]
    graph["nodes"][3]["params"]["ports"].append(
        {"node": "first", "sources": [0], "controls": {"radius": 0.1}}
    )
    inspection["positions"].append(
        {
            **first,
            "resonators": ["first"],
            "spans": first["spans"][:1],
            "controls": {"radius": 0.1},
        }
    )
    with pytest.raises(ValueError, match="overrides"):
        playing.extract(graph, inspection)


def test_graph_and_archive_digests(tmp_path):
    graph, inspection = course()
    sounds = tmp_path / "graphs"
    source = sounds / "test" / "sound.graph.json"
    source.parent.mkdir(parents=True)
    source.write_text(json.dumps(graph))
    sound = hashlib.sha256(source.read_bytes()).hexdigest()
    inspection["instrument"]["sound"] = sound
    inspection["sounds"] = "revision"
    archive = tmp_path / "public/instruments/test.zip"
    archive.parent.mkdir(parents=True)
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("inspection.json", json.dumps(inspection))
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    catalog = tmp_path / "src/components/instruments/catalog.json"
    catalog.parent.mkdir(parents=True)
    model = {"slug": "test", "sound": sound, "sha256": digest}
    catalog.write_text(json.dumps({"items": [model], "sounds": "revision"}))
    assert playing.generate(sounds, tmp_path)["notice"] == "Fixture notice"
    archive.write_bytes(b"changed")
    with pytest.raises(ValueError, match="archive"):
        playing.generate(sounds, tmp_path)
    source.write_bytes(b"changed")
    with pytest.raises(ValueError, match="graph"):
        playing.generate(sounds, tmp_path)
