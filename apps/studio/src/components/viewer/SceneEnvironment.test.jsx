import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'

const files = vi.hoisted(() => ({ state: {}, clear: null, waiting: {} }))

// Stands in for the loader: a file is ready, loading, or failed, and a failure is remembered until cleared.
vi.mock('@react-three/drei', () => {
    const clear = vi.fn(({ files: file }) => { files.state[file] = 'ready' })
    files.clear = clear
    return {
        useEnvironment: { clear },
        Environment: ({ files: file, path }) => {
            if (files.state[file] === 'failed') throw new Error(`Could not load ${file}`)
            if (files.state[file] === 'loading') {
                files.waiting[file] ??= new Promise(done => { files.arrive = () => { files.state[file] = 'ready'; done() } })
                throw files.waiting[file]
            }
            return <div data-testid="map">{path + file}</div>
        },
    }
})

import SceneEnvironment from './SceneEnvironment'

const CITY = 'potsdamer_platz_1k.hdr'
const NIGHT = 'dikhololo_night_1k.hdr'
const standIn = () => document.querySelector('hemisphereLight')
/** The scene around it, as in the viewer: it must be there whatever happens to the map. */
const scene = preset => <div data-testid="scene"><SceneEnvironment preset={preset} /><i data-testid="part" /></div>

describe('SceneEnvironment', () => {
    beforeEach(() => {
        files.state = {}
        files.waiting = {}
        files.clear.mockClear()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => vi.restoreAllMocks())

    it('uses the self-hosted map alone once it is loaded', () => {
        render(scene('city'))
        expect(screen.getByTestId('map')).toHaveTextContent(`/hdri/${CITY}`)
        expect(standIn()).toBeNull()
    })

    it('keeps the scene, lit by the stand-in, when the map cannot be loaded', () => {
        files.state[CITY] = 'failed'
        render(scene('city'))
        expect(screen.getByTestId('part')).toBeInTheDocument()
        expect(standIn()).not.toBeNull()
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(CITY), expect.any(Error))
    })

    it('does not make the scene wait for the map, and drops the stand-in when it arrives', async () => {
        files.state[CITY] = 'loading'
        render(scene('city'))
        expect(screen.getByTestId('part')).toBeVisible()
        expect(standIn()).not.toBeNull()

        await act(async () => { files.arrive() })
        expect(screen.getByTestId('map')).toBeInTheDocument()
        expect(standIn()).toBeNull()
    })

    it('tries again when the failed lighting is chosen again', () => {
        files.state[CITY] = 'failed'
        const { rerender } = render(scene('city'))
        expect(files.clear).toHaveBeenCalledWith({ files: CITY })

        rerender(scene('night'))
        expect(screen.getByTestId('map')).toHaveTextContent(NIGHT)
        rerender(scene('city'))
        expect(screen.getByTestId('map')).toHaveTextContent(CITY)
        expect(standIn()).toBeNull()
    })
})
