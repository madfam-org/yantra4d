import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { useContext } from 'react'

// The dialog itself has its own spec; here it is a probe that surfaces the
// feature string the provider passes down.
vi.mock('../../components/auth/UpgradeDialog', () => ({
    default: ({ isOpen, onClose, feature, alternatives, notice }) =>
        isOpen ? (
            <div data-testid="dialog" data-feature={feature} data-alternatives={(alternatives ?? []).join('|')} data-notice={notice}>
                {/* Twice, like the real one: the button's own click, then the dialog's onOpenChange. */}
                <button onClick={() => { onClose(); onClose() }}>close</button>
            </div>
        ) : null,
}))

import { UpgradePromptProvider } from './UpgradePromptProvider'
import { UpgradePromptContext } from './UpgradePromptContext'

function Trigger({ feature }) {
    const { triggerUpgradePrompt } = useContext(UpgradePromptContext)
    return <button onClick={() => triggerUpgradePrompt(feature)}>go</button>
}

describe('UpgradePromptProvider', () => {
    afterEach(() => { vi.useRealTimers() })

    it('passes the named feature through to the dialog', () => {
        // Callers name the thing the user reached for — "Premium Export
        // Formats (STEP)" — and the provider used to discard it and hardcode
        // 'a Pro feature', making every upsell generic.
        render(
            <UpgradePromptProvider>
                <Trigger feature="Premium Export Formats (STEP)" />
            </UpgradePromptProvider>
        )
        fireEvent.click(screen.getByText('go'))
        expect(screen.getByTestId('dialog')).toHaveAttribute(
            'data-feature', 'Premium Export Formats (STEP)'
        )
    })

    it('falls back to a generic label when no feature is named', () => {
        render(
            <UpgradePromptProvider>
                <Trigger />
            </UpgradePromptProvider>
        )
        fireEvent.click(screen.getByText('go'))
        expect(screen.getByTestId('dialog')).toHaveAttribute('data-feature', 'a Pro feature')
    })

    it('passes the free alternatives through to the dialog', () => {
        function AltTrigger() {
            const { triggerUpgradePrompt } = useContext(UpgradePromptContext)
            return <button onClick={() => triggerUpgradePrompt('CadQuery engine', { alternatives: ['a', 'b'] })}>alt</button>
        }
        render(<UpgradePromptProvider><AltTrigger /></UpgradePromptProvider>)
        fireEvent.click(screen.getByText('alt'))
        expect(screen.getByTestId('dialog')).toHaveAttribute('data-alternatives', 'a|b')
    })

    it('keeps the second message whole when it opens right after the first one closes', () => {
        // Closing used to blank the text 300 ms later without checking whether
        // a new message had opened, which then read "Upgrade your plan to access: ."
        vi.useFakeTimers()
        function TwoTriggers() {
            const { triggerUpgradePrompt } = useContext(UpgradePromptContext)
            return (
                <>
                    <button onClick={() => triggerUpgradePrompt('Premium Export Formats (3MF)')}>first</button>
                    <button onClick={() => triggerUpgradePrompt('CadQuery engine', { alternatives: ['a', 'b'], notice: 'Limit reached' })}>second</button>
                </>
            )
        }
        render(<UpgradePromptProvider><TwoTriggers /></UpgradePromptProvider>)

        fireEvent.click(screen.getByText('first'))
        fireEvent.click(screen.getByText('close'))
        expect(screen.queryByTestId('dialog')).toBeNull()
        act(() => { vi.advanceTimersByTime(100) })
        fireEvent.click(screen.getByText('second'))
        act(() => { vi.advanceTimersByTime(1000) })

        const dialog = screen.getByTestId('dialog')
        expect(dialog).toHaveAttribute('data-feature', 'CadQuery engine')
        expect(dialog).toHaveAttribute('data-alternatives', 'a|b')
        expect(dialog).toHaveAttribute('data-notice', 'Limit reached')
    })

    it('shows nothing from the previous message in the next one', () => {
        function TwoTriggers() {
            const { triggerUpgradePrompt } = useContext(UpgradePromptContext)
            return (
                <>
                    <button onClick={() => triggerUpgradePrompt('CadQuery engine', { alternatives: ['a'], notice: 'Limit reached' })}>full</button>
                    <button onClick={() => triggerUpgradePrompt('Stress map')}>plain</button>
                </>
            )
        }
        render(<UpgradePromptProvider><TwoTriggers /></UpgradePromptProvider>)

        fireEvent.click(screen.getByText('full'))
        fireEvent.click(screen.getByText('close'))
        fireEvent.click(screen.getByText('plain'))

        const dialog = screen.getByTestId('dialog')
        expect(dialog).toHaveAttribute('data-feature', 'Stress map')
        expect(dialog).toHaveAttribute('data-alternatives', '')
        expect(dialog).toHaveAttribute('data-notice', '')
    })
})
