import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './styles/admin.css'
import { SSO_CONFIG } from './lib/adminAuth'
import { initPostHog } from "./lib/analytics";
initPostHog();

// Only wrap with JanuaProvider in production (AUTH_ENABLED=true)
const AUTH_ENABLED = import.meta.env.VITE_AUTH_ENABLED === 'true'

async function bootstrap() {
    let Root = App

    if (AUTH_ENABLED) {
        const { JanuaProvider } = await import('@janua/react-sdk')

        Root = () => (
            <JanuaProvider config={SSO_CONFIG}>
                <App />
            </JanuaProvider>
        )
    }

    ReactDOM.createRoot(document.getElementById('root')).render(
        <React.StrictMode>
            <Root />
        </React.StrictMode>
    )
}

bootstrap()
