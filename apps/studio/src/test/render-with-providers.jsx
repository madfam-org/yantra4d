import React from 'react'
import { render } from '@testing-library/react'
import { ThemeProvider } from '../contexts/system/ThemeProvider'
import { LanguageProvider } from '../contexts/system/LanguageProvider'
import { AuthProvider } from '../contexts/auth/AuthProvider'
import { ManifestProvider } from '../contexts/project/ManifestProvider'
import { ProjectProvider } from '../contexts/project/ProjectProvider'
import { TierContext } from '../contexts/auth/TierProvider'
import { MemoryRouter } from 'react-router-dom'
import { tierAtLeast } from '../lib/tiers'

/**
 * Render a component wrapped in all application providers.
 *
 * @param {React.ReactElement} ui - The component to render
 * @param {object} [options] - Options
 * @param {string} [options.language='en'] - Default language
 * @param {string} [options.theme='light'] - Default theme
 * @param {string} [options.tier='guest'] - User tier
 * @param {object} [options.renderOptions] - Additional options passed to RTL render
 * @returns RTL render result
 */
export function renderWithProviders(ui, { language = 'en', theme = 'light', tier = 'guest', initialEntries = ['/'], ...renderOptions } = {}) {
  const tierValue = {
    tier,
    tierConfig: null,
    limits: null,
    limitsState: 'ready',
    allTiers: null,
    loading: false,
    canAccess: (required) => tierAtLeast(tier, required),
  }

  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ThemeProvider defaultTheme={theme} storageKey="test-theme">
        <LanguageProvider defaultLanguage={language} storageKey="test-lang">
          <AuthProvider>
            <ManifestProvider>
              <TierContext.Provider value={tierValue}>
                <ProjectProvider>
                  {ui}
                </ProjectProvider>
              </TierContext.Provider>
            </ManifestProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </MemoryRouter>,
    renderOptions
  )
}

