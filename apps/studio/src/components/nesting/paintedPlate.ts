import JSZip from 'jszip'
import { Mesh, type Group } from 'three'
import { canvasSampler } from './facetPaint'
import type { Figure } from './layout'
import { paintMap, project } from './paint'

const types = '<?xml version="1.0" encoding="UTF-8"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
  '</Types>'
const rels = '<?xml version="1.0" encoding="UTF-8"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
  '</Relationships>'

// Only the local material slots travel with the file. No machine profile,
// G-code, print settings or assumption about the physical feeder order.
export async function paintedPlate(group: Group, figure: Figure): Promise<Blob> {
  const texture = await paintMap(figure)
  const canvas = texture.image as HTMLCanvasElement
  const sample = canvasSampler(canvas, figure.palette, Math.max(3, Math.ceil(1 + 84 / figure.diameter)))
  texture.dispose()
  const objects: string[] = [], items: string[] = []
  for (const object of group.children) {
    if (!(object instanceof Mesh) || (object.name !== 'base' && object.name !== 'cap')) throw new Error('Missing body')
    const cap = object.name === 'cap'
    // Take the native index before projecting the per-corner UVs. Facet
    // attributes describe the finish, never tessellate a new print surface.
    const pos = object.geometry.getAttribute('position')
    const indices = object.geometry.index
    if (!indices) throw new Error('Expected indexed native mesh')
    project(object, figure.diameter, cap)
    const uv = object.geometry.getAttribute('uv')
    const point = (i: number): [number, number] => [uv.getX(i) * canvas.width, (1 - uv.getY(i)) * canvas.height]
    const id = objects.length + 1
    const lines = ['<object id="' + id + '" type="model" name="' + object.name + '"><mesh><vertices>']
    const mm = (n: number) => (1000 * n).toFixed(6)
    for (let i = 0; i < pos.count; ++i) {
      lines.push('<vertex x="' + mm(pos.getX(i)) + '" y="' + mm(-pos.getZ(i)) + '" z="' + mm(pos.getY(i)) + '"/>')
    }
    lines.push('</vertices><triangles>')
    for (let i = 0; i < indices.count; i += 3) {
      const a = point(i)
      // Atlas strips outside the 600 px front are the plain back and bore.
      const code = a[0] > 601 ? '0' : sample(a, point(i + 1), point(i + 2))
      const paint = code === '0' ? '' : ' paint_color="' + code + '"'
      lines.push('<triangle v1="' + indices.getX(i) + '" v2="' + indices.getX(i + 1) +
        '" v3="' + indices.getX(i + 2) + '"' + paint + '/>')
    }
    lines.push('</triangles></mesh></object>')
    objects.push(lines.join(''))
    const x = 128 + (group.children.length > 1 ? 0 : (cap ? -1 : 1) * (figure.diameter / 2 + 2))
    items.push('<item objectid="' + id + '" transform="1 0 0 0 1 0 0 0 1 ' + x + ' 128 0"/>')
  }
  const model = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"' +
    ' xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">' +
    '<metadata name="BambuStudio:3mfVersion">1</metadata>' +
    '<metadata name="Description">PLA 1-4 · ' + figure.palette.join(' · ') + '</metadata>' +
    '<resources>' + objects.join('') + '</resources><build>' + items.join('') + '</build></model>'
  const zip = new JSZip()
  for (const [name, data] of Object.entries({
    '[Content_Types].xml': types,
    '_rels/.rels': rels,
    '3D/3dmodel.model': model,
  })) zip.file(name, data, { date: new Date('2000-01-01T00:00:00Z'), createFolders: false })
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'model/3mf' })
}
