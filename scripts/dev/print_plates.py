"""Portable, geometry-only 3MF plates. Millimetres, Z up, no printer commands."""
from __future__ import annotations

import hashlib
import io
import math
import zipfile
from xml.sax.saxutils import escape

CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
CONTENT = """<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>"""
RELS = """<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>"""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def archive(members):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        for name, data in sorted(members.items()):
            info = zipfile.ZipInfo(name, (2000, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    return buffer.getvalue()


def model_3mf(plate, meshes):
    # Every repeated leaf references the same native mesh. A build item supplies
    # only a planar rotation and translation. Do not save vendor or machine state.
    output = ['<?xml version="1.0" encoding="UTF-8"?>',
              f'<model unit="millimeter" xml:lang="en-US" xmlns="{CORE}">',
              '<metadata name="Title">'+escape(plate["id"])+'</metadata>', '<resources>']
    ids = {key: i for i, key in enumerate(sorted({v["part"] for v in plate["items"]}), 1)}
    for key, index in ids.items():
        mesh = meshes[key]
        output.append(f'<object id="{index}" type="model" name="{key}"><mesh><vertices>')
        output.extend(f'<vertex x="{x:.7f}" y="{y:.7f}" z="{z:.7f}"/>' for x, y, z in mesh.vertices)
        output.append('</vertices><triangles>')
        output.extend(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in mesh.faces)
        output.append('</triangles></mesh></object>')
    output.append('</resources><build>')
    for item in plate["items"]:
        orient = "0 1 0 -1 0 0" if item["rotate"] else "1 0 0 0 1 0"
        matrix = f'{orient} 0 0 1 {item["x"]} {item["y"]} 0'
        output.append(f'<item objectid="{ids[item["part"]]}" transform="{matrix}"/>')
    output.append('</build></model>')
    return archive({"[Content_Types].xml": CONTENT, "_rels/.rels": RELS,
                    "3D/3dmodel.model": "".join(output)})


def proof(plate, data, meshes, *, edge=8, bed=256, spacing=4):
    """Have an independent reader reconstruct each print in the slicer frame."""
    import numpy as np
    import trimesh

    model = trimesh.load(io.BytesIO(data), file_type="3mf", force="scene")
    bodies = list(model.dump())
    if len(bodies) != len(plate["items"]):
        raise ValueError(f'{plate["id"]}: build item count')
    placed = []
    expected = sorted((v["x"], v["y"], v["part"], v["rotate"]) for v in plate["items"])
    for leaf in bodies:
        lo, hi = leaf.bounds
        mid = (lo+hi)/2
        i = min(range(len(expected)), key=lambda i: math.dist(expected[i][:2], mid[:2]))
        x, y, part, turn = expected.pop(i)
        original = meshes[part]
        extents = original.extents[[1, 0, 2]] if turn else original.extents
        if (not leaf.is_volume or not np.allclose(extents, leaf.extents, atol=1e-4)
                or not math.isclose(leaf.volume, original.volume, rel_tol=1e-5)
                or not np.allclose(mid[:2], [x, y], atol=1e-4)
                or abs(lo[2]) > 1e-5 or min(lo[:2]) < edge-1e-4 or max(hi[:2]) > bed-edge+1e-4):
            raise ValueError(f'{plate["id"]}: invalid position or body for {part}')
        for other_lo, other_hi in placed:
            if max(np.maximum(other_lo-hi, lo-other_hi)[:2]) < spacing-1e-4:
                raise ValueError(f'{plate["id"]}: parts too close')
        placed.append((lo, hi))
    return len(placed)
