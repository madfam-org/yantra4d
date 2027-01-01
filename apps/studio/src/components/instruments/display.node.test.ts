// @vitest-environment node
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  Box3, BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, FrontSide,
  Group, Matrix4, Mesh, MeshBasicMaterial, Scene, Vector3,
} from 'three'
import { models, unpack, url } from './inspection'
import { shadeSeams } from './seamNormals'
import { createSection, cutPlane, initialCut } from './section'
import { readSurfaces } from './surfaces'

async function fixture(slug: string) {
  const row = models.find(m => m.slug === slug)!
  return unpack(row,Uint8Array.from(readFileSync('public'+url(row))).buffer)
}

describe('Illustrative finishes on verified parts', () => {
  it('binds two different colours from one guitar cartridge and keeps standard parts separate', async () => {
    const pack = await fixture('classical-guitar')
    expect(pack.surfaces.get('soundboard')).toMatchObject({ finish:'wood', color:'#f2bd7c' })
    expect(pack.surfaces.get('back')).toMatchObject({ finish:'wood', color:'#884d39' })
    expect(pack.surfaces.get('string_1')).toEqual({ finish:'metal' })
    const archive = await JSZip.loadAsync(await pack.archive.arrayBuffer())
    const model = pack.inspection.instrument
    const source = { type:'cartridge' as const, slug:'guitar-plate', part:'soundboard' }
    const node = { name:'soundboard', source }
    await expect(readSurfaces(archive,model,[node,node],pack.parts)).rejects.toThrow('Invalid part binding')
    await expect(readSurfaces(archive,model,[{ ...node,name:'neck' }],pack.parts)).rejects.toThrow('Part finish mismatch')
    await expect(readSurfaces(archive,model,[node],pack.parts)).rejects.toThrow('Incomplete surface table')
  })

  it('uses the assembly context for shared tubes, keys, bronze and bellows', async () => {
    const brass = (await fixture('trumpet')).surfaces
    expect(brass.get('lead')).toEqual(brass.get('bell'))
    expect(brass.get('lead')?.finish).toBe('metal')
    expect(brass.get('touch_3')?.color).not.toBe(brass.get('lead')?.color)
    const piano = (await fixture('piano')).surfaces
    expect(piano.get('key_060')?.accidental).toBe(false)
    expect(piano.get('key_061')?.accidental).toBe(true)
    expect((await fixture('cymbal')).surfaces.get('plate')?.finish).toBe('metal')
    expect((await fixture('bagpipe')).surfaces.get('bag')?.finish).toBe('fabric')
  })
})

describe('CAD shading and inspection', () => {
  it('smooths a shallow shared seam, leaving sharp steps, slots, positions and indexing untouched', () => {
    const geometry = new BufferGeometry()
    const angle = Math.PI/12
    const xyz = [0,0,0, 0,0,0, 0,0,0, 0,0,0.00001]
    const positions = new Float32BufferAttribute(xyz,3)
    const normals = new Float32BufferAttribute([1,0,0, Math.cos(angle),Math.sin(angle),0, 0,1,0, 1,0,0],3)
    geometry.setAttribute('position',positions)
    geometry.setAttribute('normal',normals)
    geometry.setIndex([0,1,2, 0,2,3])
    const original = positions.array.slice()
    shadeSeams(geometry)
    for (const i of [0,1]) {
      expect(normals.getX(i)).toBeCloseTo(Math.cos(angle/2),6)
      expect(normals.getY(i)).toBeCloseTo(Math.sin(angle/2),6)
    }
    expect(Array.from(normals.array.slice(6))).toEqual([0,1,0, 1,0,0])
    expect(positions.array).toEqual(original)
    expect(Array.from(geometry.index!.array)).toEqual([0,1,2, 0,2,3])
  })

  it('reports a translated, rotated assembly in source millimetres and faces the eye', () => {
    const root = new Matrix4().makeRotationX(-Math.PI/2).setPosition(30,20,10)
    const local = new Box3(new Vector3(-10,0,-50),new Vector3(350,12,4))
    const bounds = local.clone().applyMatrix4(root)
    const eye = new Vector3(0.3,0.8,-0.1)
    const cut = initialCut(bounds,root,eye)
    expect(cut).toEqual({ axis:'z', value:-23, min:-50, max:4, reverse:false })
    const inside = new Vector3(0,0,-41).applyMatrix4(root)
    expect(cutPlane(cut,root).distanceToPoint(inside)).toBeCloseTo(18)
    expect(cutPlane({ ...cut, reverse:true },root).distanceToPoint(inside)).toBeCloseTo(-18)
    expect(initialCut(bounds,root,eye,'x')).toMatchObject({ axis:'x', value:170 })
  })

  it.each([true,false])('clips picking, materials and overlays together with stencil support %s', stencil => {
    const scene = new Scene()
    const root = new Group()
    const block = new Mesh(new BoxGeometry(),new MeshBasicMaterial())
    const overlay = new MeshBasicMaterial()
    root.add(block)
    const extent = new Box3().setFromObject(root)
    const model = { scene:root, root, bounds:new Map([['block',extent]]), extent, meshes:new Map([['block',block]]) }
    const section = createSection(scene,model,[overlay],stencil)
    const cut = initialCut(extent,root.matrixWorld,new Vector3(0,0,1))
    const eyeSide = new Vector3(0,0,0.2)
    expect(section.visible(eyeSide)).toBe(true)
    section.set(cut,new Color())
    expect(section.visible(eyeSide)).toBe(false)
    expect(block.material.side).toBe(DoubleSide)
    expect(overlay.clippingPlanes).toBe(block.material.clippingPlanes)
    expect(block.children.length).toBe(stencil ? 2 : 0)
    for (const child of block.children) expect((child as Mesh).geometry).toBe(block.geometry)
    expect(scene.children[0].visible).toBe(stencil)
    section.set({ ...cut,value:0.3 },new Color())
    expect(section.visible(eyeSide)).toBe(true)
    block.material = new MeshBasicMaterial()
    section.refresh(new Color())
    expect(block.material.clippingPlanes).toHaveLength(1)
    section.set(null,new Color())
    expect(overlay.clippingPlanes).toBeNull()
    expect(block.material.side).toBe(FrontSide)
    expect(scene.children[0].visible).toBe(false)
    section.dispose()
    expect(block.children).toHaveLength(0)
    expect(scene.children).toHaveLength(0)
  })
})
