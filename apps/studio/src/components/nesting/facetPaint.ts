// Paint records use the Bambu Studio / OrcaSlicer facet convention. Coordinates
// stay on the original mesh. A record subdivides a face only for colour.
// Reference: BambuStudio src/libslic3r/TriangleSelector.cpp (serialize).
const leaf = ['0', '8', '0C', '1C'] // default ground, then material slots 2–4

type Point = [number, number]

// Integral images avoid visiting the interior of an unbroken colour at every
// resolution. This matters on large flat leaves with thin rules at the edges.
export function facetSampler(width: number, height: number, pixels: Uint8Array, tolerance: number) {
  if (pixels.length !== width * height || !(tolerance > 0)) throw new Error('Invalid paint field')
  const stride = width + 1, length = stride * (height + 1)
  const sums = new Uint32Array(length), squares = new Uint32Array(length)
  for (let y = 0; y < height; ++y) {
    let value = 0, square = 0
    for (let x = 0; x < width; ++x) {
      const c = pixels[y * width + x]
      if (c > 3) throw new Error('The A1 palette has four slots')
      value += c
      square += c * c
      const i = (y + 1) * stride + x + 1
      sums[i] = value + sums[i - stride]
      squares[i] = square + squares[i - stride]
    }
  }
  const sum = (v: Uint32Array, a: number, b: number, c: number, d: number) =>
    v[d * stride + c] - v[d * stride + a] - v[b * stride + c] + v[b * stride + a]
  const column = (v: number) => Math.max(0, Math.min(width - 1, Math.floor(v)))
  const row = (v: number) => Math.max(0, Math.min(height - 1, Math.floor(v)))
  const half = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  function triangle(a: Point, b: Point, c: Point, depth = 0): string {
    const left = column(Math.min(a[0], b[0], c[0])), right = 1 + column(Math.max(a[0], b[0], c[0]))
    const top = row(Math.min(a[1], b[1], c[1])), bottom = 1 + row(Math.max(a[1], b[1], c[1]))
    const n = (right - left) * (bottom - top)
    const value = sum(sums, left, top, right, bottom)
    if (value * value === n * sum(squares, left, top, right, bottom)) return leaf[value / n]
    if (Math.max(right - left, bottom - top) <= tolerance || depth >= 11) {
      const x = column((a[0] + b[0] + c[0]) / 3)
      const y = row((a[1] + b[1] + c[1]) / 3)
      return leaf[pixels[y * width + x]]
    }
    const ab = half(a, b), bc = half(b, c), ca = half(c, a)
    const i = triangle(a, ab, ca, depth + 1), j = triangle(ab, b, bc, depth + 1)
    const k = triangle(bc, c, ca, depth + 1), centre = triangle(ab, bc, ca, depth + 1)
    if (i === j && j === k && k === centre && i.length <= 2) return i
    // Read right-to-left. 3 denotes a four-way midpoint split.
    return i + j + k + centre + '3'
  }
  return triangle
}

export function canvasSampler(canvas: HTMLCanvasElement, palette: string[], tolerance: number) {
  if (palette.length < 2 || palette.length > 4 || !palette.every(hex => /^#[a-f0-9]{6}$/i.test(hex))) {
    throw new Error('Invalid print palette')
  }
  const { width, height } = canvas
  const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  const colors = palette.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)))
  const pixels = new Uint8Array(width * height)
  for (let n = 0; n < pixels.length; ++n) {
    const i = n * 4
    let nearest = Infinity
    for (let j = 0; j < colors.length; ++j) {
      const [r, g, b] = colors[j]
      const distance = (data[i] - r) ** 2 + (data[i + 1] - g) ** 2 + (data[i + 2] - b) ** 2
      if (distance < nearest) { pixels[n] = j; nearest = distance }
    }
  }
  return facetSampler(width, height, pixels, tolerance)
}
