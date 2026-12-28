interface MeshPart {
    type: string
    url?: string
    isGlb?: boolean
}

interface DisplayedGeometry {
    parts?: MeshPart[]
    headDiffMode?: boolean
    headParts?: MeshPart[]
    prerenderedPreviewUrl?: string | null
    sweepFrames?: { parts: { part: string; url: string }[] }[] | null
    sweepFrameIndex?: number
}

// A new object, a different part order and a new download format all leave
// the same surface under the measurement.
function assets(parts: MeshPart[]) {
    return parts.map(p => JSON.stringify([p.type, p.url, !!p.isGlb])).sort()
}

/** Both the first click and the completed dimensions belong to these assets. */
export function measurementKeyFor({
    parts = [], headDiffMode = false, headParts = [], prerenderedPreviewUrl = null,
    sweepFrames, sweepFrameIndex = 0,
}: DisplayedGeometry) {
    if (sweepFrames?.length) {
        const frame = sweepFrames[sweepFrameIndex]
        return JSON.stringify(['sweep', frame?.parts.map(p => [p.part, p.url])])
    }
    if (parts.length) return JSON.stringify(['render', assets(parts), headDiffMode ? assets(headParts) : null])
    return JSON.stringify(['preview', prerenderedPreviewUrl])
}
