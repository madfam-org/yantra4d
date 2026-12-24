/**
 * The outline of a mesh: the edges where the surface turns by more than an angle, or ends.
 *
 * It draws what three's EdgesGeometry draws, except where more than two faces meet on an edge.
 * EdgesGeometry pairs the first two and takes any other for the rim of an open surface. A
 * prerendered preview is every piece of an assembly in one mesh, and where two pieces share a
 * face each of its edges carries four faces: every triangle in it was outlined. Here each face
 * is matched with the one that best continues it, and the edge is part of the outline only when
 * a face is left without a smooth continuation.
 *
 * No three.js here: the edge worker imports this file.
 */

/** Points closer than this (in mm) are one point, as in EdgesGeometry. */
const POINTS_PER_UNIT = 1e4

const NONE = -1

/**
 * @param positions three floats per vertex
 * @param index three vertices per face; without it every three vertices are a face
 * @param thresholdDeg faces that meet at more than this make an edge
 * @returns six floats per segment
 */
export function featureEdges(positions: Float32Array, index: Uint32Array | null, thresholdDeg: number): Float32Array {
    const cornerCount = Math.floor((index ? index.length : positions.length / 3) / 3) * 3
    const vertexAt = (corner: number) => (index ? index[corner] : corner)

    // Corners at the same place share a point number.
    const points = new Map<string, number>()
    const pointOf = new Int32Array(cornerCount)
    for (let c = 0; c < cornerCount; c++) {
        const p = vertexAt(c) * 3
        const key = `${Math.round(positions[p] * POINTS_PER_UNIT)},${Math.round(positions[p + 1] * POINTS_PER_UNIT)},${Math.round(positions[p + 2] * POINTS_PER_UNIT)}`
        let point = points.get(key)
        if (point === undefined) points.set(key, point = points.size)
        pointOf[c] = point
    }

    // Side k of a face runs from its corner k to the next one. The sides on the same edge, in
    // either direction, are chained: `last` holds the latest one, `previous` the one before it.
    const normals = new Float64Array(cornerCount)
    const last = new Map<number, number>()
    const previous = new Int32Array(cornerCount).fill(NONE)
    const endOf = (side: number) => (side % 3 === 2 ? side - 2 : side + 1)
    for (let f = 0; f < cornerCount; f += 3) {
        const a = pointOf[f], b = pointOf[f + 1], c = pointOf[f + 2]
        if (a === b || b === c || c === a) continue
        const p = vertexAt(f) * 3, q = vertexAt(f + 1) * 3, r = vertexAt(f + 2) * 3
        const ux = positions[q] - positions[p], uy = positions[q + 1] - positions[p + 1], uz = positions[q + 2] - positions[p + 2]
        const vx = positions[r] - positions[p], vy = positions[r + 1] - positions[p + 1], vz = positions[r + 2] - positions[p + 2]
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
        const length = Math.hypot(nx, ny, nz)
        if (length > 0) { normals[f] = nx / length; normals[f + 1] = ny / length; normals[f + 2] = nz / length }
        for (let side = f; side < f + 3; side++) {
            const from = pointOf[side], to = pointOf[endOf(side)]
            const edge = from < to ? from * points.size + to : to * points.size + from
            previous[side] = last.get(edge) ?? NONE
            last.set(edge, side)
        }
    }

    const smooth = Math.cos((thresholdDeg * Math.PI) / 180)
    const segments: number[] = []
    const forward: number[] = [], backward: number[] = []
    for (const latest of last.values()) {
        forward.length = backward.length = 0
        for (let side = latest; side !== NONE; side = previous[side]) {
            (pointOf[side] < pointOf[endOf(side)] ? forward : backward).push(side - (side % 3))
        }
        // Two faces that continue each other run along their edge in opposite directions.
        let outlined = forward.length !== backward.length
        while (!outlined && forward.length > 0) {
            const f = forward.pop()!
            let best = 0, bestDot = -Infinity
            for (let i = 0; i < backward.length; i++) {
                const g = backward[i]
                const dot = normals[f] * normals[g] + normals[f + 1] * normals[g + 1] + normals[f + 2] * normals[g + 2]
                if (dot > bestDot) { best = i; bestDot = dot }
            }
            backward.splice(best, 1)
            outlined = bestDot <= smooth
        }
        if (!outlined) continue
        for (const corner of [latest, endOf(latest)]) {
            const p = vertexAt(corner) * 3
            segments.push(positions[p], positions[p + 1], positions[p + 2])
        }
    }
    return Float32Array.from(segments)
}
