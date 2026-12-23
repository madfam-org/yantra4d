import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/ui/button', () => ({
    Button: ({ children, onClick }) => <button onClick={onClick}>{children}</button>,
}))

import LoginPage from './LoginPage'

describe('LoginPage', () => {
    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => { }) })
    afterEach(() => { vi.restoreAllMocks() })

    it('names the app and offers Janua as the only way in', () => {
        render(<LoginPage auth={{ signInWithJanua: vi.fn() }} />)
        expect(screen.getByRole('heading', { name: 'Admin Panel' })).toBeInTheDocument()
        // Janua has no social providers configured, and a password typed here
        // cannot become a token for this API, so neither may reappear.
        expect(screen.getAllByRole('button')).toHaveLength(1)
        expect(screen.getByRole('button', { name: 'Sign in with Janua' })).toBeInTheDocument()
        expect(screen.queryByText(/google|github/i, { selector: 'button' })).not.toBeInTheDocument()
        expect(document.querySelector('input')).toBeNull()
    })

    it('starts the hosted sign-in', async () => {
        const signInWithJanua = vi.fn().mockResolvedValue(undefined)
        render(<LoginPage auth={{ signInWithJanua }} />)
        fireEvent.click(screen.getByRole('button', { name: 'Sign in with Janua' }))
        await waitFor(() => expect(signInWithJanua).toHaveBeenCalledTimes(1))
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('says so when sign-in cannot start, and clears it on the next try', async () => {
        const signInWithJanua = vi.fn().mockRejectedValueOnce(new Error('storage blocked')).mockResolvedValueOnce(undefined)
        render(<LoginPage auth={{ signInWithJanua }} />)
        const button = screen.getByRole('button', { name: 'Sign in with Janua' })
        fireEvent.click(button)
        expect(await screen.findByRole('alert')).toHaveTextContent(/could not start/i)
        fireEvent.click(button)
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    })
})
