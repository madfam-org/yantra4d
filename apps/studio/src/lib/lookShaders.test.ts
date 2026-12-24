import { describe, it, expect } from 'vitest'
import { BoxGeometry, ShaderLib, Vector3, type WebGLProgramParametersWithUniforms } from 'three'
import { MATERIAL_LOOKS } from './materialLooks'
import { applyLook, lookProgramKey, lookSurface, lookUniforms, type TexturedLook } from './lookShaders'

const TEXTURED = MATERIAL_LOOKS.filter((look): look is TexturedLook => look !== 'plain')

/** What three hands to onBeforeCompile for a standard material. */
const compile = (look: TexturedLook) => {
  const { vertexShader, fragmentShader } = ShaderLib.standard
  const shader = { uniforms: { own: { value: 1 } }, vertexShader, fragmentShader } as unknown as WebGLProgramParametersWithUniforms
  applyLook(shader, look, lookUniforms(new BoxGeometry(10, 40, 20)))
  return shader
}

describe('applyLook', () => {
  // The additions hang on three's own #include lines. If an upgrade renames one, the
  // replacement does nothing and the look quietly disappears, so each one is checked.
  it.each(TEXTURED)('finds every place it needs in three\'s standard shader (%s)', (look) => {
    const { vertexShader, fragmentShader } = compile(look)
    expect(vertexShader).toContain('varying vec3 vLookPosition;')
    expect(vertexShader).toContain('vLookPosition = position;')
    expect(fragmentShader).toContain('uniform vec3 uLookCentre;')
    expect(fragmentShader).toContain('vec3 p = vLookPosition - uLookCentre;')
    expect(fragmentShader).toContain('roughnessFactor + lookRough')
    expect(fragmentShader).toContain('normalMatrix * lookBump')
    expect(fragmentShader.includes('lookEdge')).toBe(look === 'clear')
  })

  it('mirrors the lighting photo the right way up on metal, and only there', () => {
    const metal = compile('metal').fragmentShader
    // Both three's diffuse and its mirrored light, whose names an upgrade could change.
    expect(metal).toContain('envMapRotation * lookUpright * worldNormal')
    expect(metal).toContain('envMapRotation * lookUpright * reflectVec')
    expect(metal).toContain('radiance = mix(')
    // By columns: the part's Z goes to the photo's Y, which is its sky.
    expect(metal).toContain('lookUpright = mat3(1, 0, 0, 0, 0, -1, 0, 1, 0)')
    for (const look of TEXTURED.filter(look => look !== 'metal')) expect(compile(look).fragmentShader).not.toContain('lookUpright')
  })

  it('adds its uniforms without dropping three\'s', () => {
    expect(Object.keys(compile('wood').uniforms).sort()).toEqual(['own', 'uLookCentre', 'uLookGrain', 'uLookHalf'])
  })

  it('gives each look a program of its own', () => {
    expect(new Set(TEXTURED.map(lookProgramKey)).size).toBe(TEXTURED.length)
  })
})

describe('lookUniforms', () => {
  it('centres the pattern on the part and runs the grain along its longest side', () => {
    const uniforms = lookUniforms(new BoxGeometry(10, 40, 20).translate(5, 0, 0))
    expect(uniforms.uLookCentre.value).toEqual(new Vector3(5, 0, 0))
    expect(uniforms.uLookHalf.value).toEqual(new Vector3(5, 20, 10))
    expect(uniforms.uLookGrain.value).toBe(1)
    expect(lookUniforms(new BoxGeometry(10, 4, 20)).uLookGrain.value).toBe(2)
    expect(lookUniforms(new BoxGeometry(10, 10, 10)).uLookGrain.value).toBe(0)
  })

  it('follows each side of a frame when told it is one', () => {
    expect(lookUniforms(new BoxGeometry(10, 40, 2), 'frame').uLookGrain.value).toBe(3)
  })
})

it('keeps metal short of fully metallic, which is black until the lighting file arrives', () => {
  expect(lookSurface('metal').metalness).toBeLessThan(0.9)
})
