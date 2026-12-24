import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render } from '@testing-library/react'
import { BoxGeometry, ShaderLib } from 'three'
import PartMaterial from './PartMaterial'

const { materials } = vi.hoisted(() => ({ materials: [] }))
// react-three-fiber's elements are unknown tags to the DOM, so read their props as they are made.
vi.mock('react/jsx-dev-runtime', async (original) => {
  const actual = await original()
  return { ...actual, jsxDEV: (type, props, ...rest) => {
    if (type !== 'meshStandardMaterial') return actual.jsxDEV(type, props, ...rest)
    materials.push(props)
    return null
  } }
})

const geometry = new BoxGeometry(10, 40, 20)
const show = (props) => {
  render(<PartMaterial geometry={geometry} color="#336699" {...props} />)
  return materials.at(-1)
}

describe('PartMaterial', () => {
  beforeEach(() => { materials.length = 0 })
  afterEach(() => vi.restoreAllMocks())

  it('draws a plain part with the surface parts had before looks', () => {
    const material = show({ look: 'plain' })
    expect(material).toMatchObject({ color: '#336699', roughness: 0.5, metalness: 0.1 })
    expect(material.onBeforeCompile).toBeUndefined()
  })

  it('tints a look with the part colour and hooks its pattern into the shader', () => {
    const material = show({ look: 'wood', emissive: '#336699', emissiveIntensity: 0.15 })
    expect(material).toMatchObject({ color: '#336699', vertexColors: false, transparent: false, depthWrite: true, emissiveIntensity: 0.15 })
    const shader = { uniforms: {}, ...ShaderLib.standard }
    material.onBeforeCompile(shader)
    expect(shader.fragmentShader).toContain('lookWood(p, n, color, rough)')
    expect(material.customProgramCacheKey()).toBe('y4d-look-wood')
  })

  it('lets the colours of the mesh show through a look untinted', () => {
    expect(show({ look: 'metal', vertexColors: true })).toMatchObject({ color: '#ffffff', vertexColors: true })
  })

  it('makes only the clear look see-through', () => {
    expect(show({ look: 'clear' })).toMatchObject({ transparent: true, depthWrite: false })
    expect(show({ look: 'fabric' })).toMatchObject({ transparent: false, depthWrite: true })
  })
})
