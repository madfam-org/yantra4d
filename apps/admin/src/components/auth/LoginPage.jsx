import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * LoginPage — one button that opens Janua's hosted login.
 *
 * The page used to embed @janua/ui's sign-in form. Its Google, GitHub and Janua
 * buttons opened a path Janua does not serve, and its password form cannot
 * produce a token for this app's API. Janua's own page offers every method that
 * is set up there, so this one does not list them.
 *
 * @param {{ auth: ReturnType<import('../../hooks/useJanuaAuth').useJanuaAuth> }} props
 */
export default function LoginPage({ auth }) {
    const [failed, setFailed] = useState(false)

    const signIn = async () => {
        setFailed(false)
        try {
            await auth.signInWithJanua()
        } catch (err) {
            console.error('Sign-in could not start:', err)
            setFailed(true)
        }
    }

    return (
        <main className="flex min-h-screen items-center justify-center bg-background px-4">
            <div className="w-full max-w-sm">
                <div className="mb-6 text-center">
                    <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground font-black text-sm tracking-tight">
                        Y4D
                    </div>
                    <h1 className="text-2xl font-bold">Admin Panel</h1>
                    <p className="text-sm text-muted-foreground">Yantra4D Project Management</p>
                </div>

                <div className="space-y-4 rounded-lg border border-border bg-card p-6">
                    <p className="text-balance text-center text-sm text-muted-foreground">
                        You sign in on Janua&rsquo;s page, then come back here.
                    </p>
                    <Button size="lg" className="w-full" onClick={signIn}>
                        <KeyRound aria-hidden="true" />
                        Sign in with Janua
                    </Button>
                    {failed && (
                        <p role="alert" className="text-balance text-center text-sm text-destructive-readable">
                            Sign-in could not start. Allow this site to store data in your browser, then try again.
                        </p>
                    )}
                </div>

                <p className="mt-4 text-center text-xs text-muted-foreground">
                    Authentication powered by{' '}
                    <a href="https://github.com/madfam-org/janua" target="_blank" rel="noreferrer" className="underline hover:text-foreground transition-colors">
                        Janua
                    </a>
                </p>
            </div>
        </main>
    )
}
