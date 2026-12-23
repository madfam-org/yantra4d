import tailwindcssAnimate from "tailwindcss-animate"

/** @type {import('tailwindcss').Config} */
export default {
    darkMode: ["class"],
    content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
    theme: {
    	extend: {
    		screens: {
    			xs: '360px',
    			// MUST NOT be named `landscape`: Tailwind ships a built-in
    			// `landscape` variant (`@media (orientation: landscape)`, see
    			// corePlugins.js `addVariant('landscape', ...)`). A custom screen
    			// with that key collides with it and the built-in wins, so the
    			// `max-width` guard below is silently dropped and every
    			// `landscape:` utility fires at desktop widths too.
    			'phone-landscape': {
    				raw: '(orientation: landscape) and (max-width: 1023px)'
    			}
    		},
    		borderRadius: {
    			lg: 'var(--radius)',
    			md: 'calc(var(--radius) - 2px)',
    			sm: 'calc(var(--radius) - 4px)'
    		},
    		colors: {
    			background: 'hsl(var(--background))',
    			foreground: 'hsl(var(--foreground))',
    			card: {
    				DEFAULT: 'hsl(var(--card))',
    				foreground: 'hsl(var(--card-foreground))'
    			},
    			popover: {
    				DEFAULT: 'hsl(var(--popover))',
    				foreground: 'hsl(var(--popover-foreground))'
    			},
    			primary: {
    				DEFAULT: 'hsl(var(--primary))',
    				// Accent TEXT under 24px (DESIGN.md, the Readable Accent Rule).
    				readable: 'hsl(var(--primary-readable))',
    				foreground: 'hsl(var(--primary-foreground))'
    			},
    			secondary: {
    				DEFAULT: 'hsl(var(--secondary))',
    				foreground: 'hsl(var(--secondary-foreground))'
    			},
    			muted: {
    				DEFAULT: 'hsl(var(--muted))',
    				foreground: 'hsl(var(--muted-foreground))'
    			},
    			accent: {
    				DEFAULT: 'hsl(var(--accent))',
    				foreground: 'hsl(var(--accent-foreground))'
    			},
    			destructive: {
    				DEFAULT: 'hsl(var(--destructive))',
    				// Error TEXT (DESIGN.md, the Error Text Rule).
    				readable: 'hsl(var(--destructive-readable))',
    				foreground: 'hsl(var(--destructive-foreground))'
    			},
    			// Status text and icons; tint a surface with the same token at 10-15 %.
    			plate: 'hsl(var(--plate))',
    			warning: 'hsl(var(--warning-readable) / <alpha-value>)',
    			success: 'hsl(var(--success-readable) / <alpha-value>)',
    			border: 'hsl(var(--border))',
    			input: 'hsl(var(--input))',
    			ring: 'hsl(var(--ring))',
    			chart: {
    				'1': 'hsl(var(--chart-1))',
    				'2': 'hsl(var(--chart-2))',
    				'3': 'hsl(var(--chart-3))',
    				'4': 'hsl(var(--chart-4))',
    				'5': 'hsl(var(--chart-5))'
    			}
    		},
    		keyframes: {
    			'accordion-down': {
    				from: {
    					height: '0'
    				},
    				to: {
    					height: 'var(--radix-accordion-content-height)'
    				}
    			},
    			'accordion-up': {
    				from: {
    					height: 'var(--radix-accordion-content-height)'
    				},
    				to: {
    					height: '0'
    				}
    			},
    			indeterminate: {
    				'0%': { transform: 'translateX(-100%)' },
    				'100%': { transform: 'translateX(200%)' }
    			}
    		},
    		animation: {
    			'accordion-down': 'accordion-down 0.2s ease-out',
    			'accordion-up': 'accordion-up 0.2s ease-out',
    			indeterminate: 'indeterminate 1.5s ease-in-out infinite'
    		}
    	}
    },
    plugins: [tailwindcssAnimate],
}
