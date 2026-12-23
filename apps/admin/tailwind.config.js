import tailwindcssAnimate from 'tailwindcss-animate'

/** @type {import('tailwindcss').Config} */
export default {
    darkMode: ['class'],
    content: [
        './index.html',
        './src/**/*.{js,jsx}',
        // Also scan studio's shared shadcn components
        '../studio/src/components/ui/**/*.{js,jsx}',
        // The Janua sign-in ships as TypeScript source and is styled by its
        // host: unscanned, its layout utilities were never generated.
        './node_modules/@janua/ui/src/**/*.{ts,tsx}',
    ],
    theme: {
        screens: {
            xs: '360px',
            sm: '640px',
            md: '768px',
            lg: '1024px',
            xl: '1280px',
            '2xl': '1536px',
            // MUST NOT be named `landscape`: Tailwind ships a built-in
            // `landscape` variant (`@media (orientation: landscape)`). A custom
            // screen with that key collides with it and the built-in wins,
            // silently dropping the `max-width` guard so the utility fires at
            // desktop widths too.
            'phone-landscape': { raw: '(orientation: landscape) and (max-width: 1023px)' },
        },
        extend: {
            borderRadius: {
                lg: 'var(--radius)',
                md: 'calc(var(--radius) - 2px)',
                sm: 'calc(var(--radius) - 4px)',
            },
            colors: {
                background: 'hsl(var(--background))',
                foreground: 'hsl(var(--foreground))',
                card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
                popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
                primary: { DEFAULT: 'hsl(var(--primary) / <alpha-value>)', readable: 'hsl(var(--primary-readable))', foreground: 'hsl(var(--primary-foreground))' },
                secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
                muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
                accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
                destructive: { DEFAULT: 'hsl(var(--destructive) / <alpha-value>)', foreground: 'hsl(var(--destructive-foreground))', readable: 'hsl(var(--destructive-readable) / <alpha-value>)' },
                warning: 'hsl(var(--warning-readable) / <alpha-value>)',
                success: 'hsl(var(--success-readable) / <alpha-value>)',
                border: 'hsl(var(--border))',
                input: 'hsl(var(--input))',
                ring: 'hsl(var(--ring))',
            },
        },
    },
    plugins: [tailwindcssAnimate],
}
