import React, { useState, useCallback } from 'react';
import UpgradeDialog from '../../components/auth/UpgradeDialog';

import { UpgradePromptContext, type UpgradePromptOptions } from './UpgradePromptContext';

interface UpgradePromptProviderProps {
    children: React.ReactNode
}

export function UpgradePromptProvider({ children }: UpgradePromptProviderProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [feature, setFeature] = useState('');
    const [alternatives, setAlternatives] = useState<string[]>([]);
    const [notice, setNotice] = useState('');

    const triggerUpgradePrompt = useCallback((feature?: string, options?: UpgradePromptOptions) => {
        // Callers pass the specific thing the user just reached for —
        // "Premium Export Formats (STEP)", "CadQuery Cloud Rendering" — and
        // this used to discard it and hardcode 'a Pro feature', so every
        // upsell was generic. Show what they actually wanted.
        setFeature(feature || 'a Pro feature');
        setAlternatives(options?.alternatives ?? []);
        setNotice(options?.notice ?? '');
        setIsOpen(true);
    }, []);

    const closeUpgradePrompt = useCallback(() => {
        // Leave the text alone: it stays readable while the dialog fades out,
        // and the next trigger replaces all of it. Clearing it on a timer
        // blanked a message opened within 300 ms of closing the last one.
        setIsOpen(false);
    }, []);

    return (
        <UpgradePromptContext.Provider value={{ triggerUpgradePrompt, closeUpgradePrompt }}>
            {children}
            <UpgradeDialog isOpen={isOpen} onClose={closeUpgradePrompt} feature={feature} alternatives={alternatives} notice={notice} />
        </UpgradePromptContext.Provider>
    );
}
