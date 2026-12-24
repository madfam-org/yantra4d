import { YantraCartridge, RenderOptions, RenderResult, YantraParameter } from './types';

export interface YantraEngineOptions {
    apiBase: string; // The URL of the Yantra API backend (e.g. http://localhost:5000)
}

/**
 * Headless SDK for rendering Yantra4D Cartridges.
 */
export class YantraEngine {
    private apiBase: string;

    constructor(options: YantraEngineOptions) {
        this.apiBase = options.apiBase;
    }

    /**
     * Evaluates the constraints of a cartridge and returns violations if any.
     * This logic is extracted from the React components for headless testing.
     */
    public evaluateConstraints(cartridge: YantraCartridge, params: Record<string, any>): Record<string, string[]> {
        const violations: Record<string, string[]> = {};
        const manifest = cartridge.manifest;

        for (const p of manifest.parameters) {
            if (p.min !== undefined && params[p.id] < p.min) {
                violations[p.id] = violations[p.id] || [];
                violations[p.id].push(`Value must be >= ${p.min}`);
            }
            if (p.max !== undefined && params[p.id] > p.max) {
                violations[p.id] = violations[p.id] || [];
                violations[p.id].push(`Value must be <= ${p.max}`);
            }
        }

        if (manifest.constraints) {
            for (const constraint of manifest.constraints) {
                try {
                    const result = this._evaluateRule(constraint.rule, params);
                    if (result === false) {
                        const affected = constraint.affects || this._extractParamIds(constraint.rule, manifest.parameters);
                        const msg = constraint.message?.en || constraint.rule;
                        for (const paramId of affected) {
                            violations[paramId] = violations[paramId] || [];
                            violations[paramId].push(msg);
                        }
                    }
                } catch {
                    // Skip malformed constraint expressions
                }
            }
        }

        return violations;
    }

    private static readonly MATH_FUNC_NAMES = [
        'sin', 'cos', 'tan', 'abs', 'sqrt', 'pow', 'min', 'max',
        'floor', 'ceil', 'round', 'PI', 'E',
    ];

    /** A whole name in a rule: a parameter, a math function or a literal. */
    private static readonly NAME_PATTERN = /\b[A-Za-z_]\w*/g;

    private _evaluateRule(rule: string, params: Record<string, any>): boolean {
        // Swap whole names only, in one pass. Replacing plain text also hits a name
        // inside a longer word: with a parameter `a`, `max(a, 3) <= 4` turned into
        // `m5x(5, 3) <= 4`, which _safeEval refuses, so the rule was never checked.
        // Skip names that collide with math function names
        const mathNames = new Set(YantraEngine.MATH_FUNC_NAMES);
        const expr = rule.replace(YantraEngine.NAME_PATTERN, (name) => {
            if (mathNames.has(name) || !Object.prototype.hasOwnProperty.call(params, name)) return name;
            const val = params[name];
            return typeof val === 'string' ? `"${val}"` : String(val);
        });

        return this._safeEval(expr);
    }

    private _safeEval(expr: string): boolean {
        const cleaned = expr.trim();
        // Allow digits, whitespace, decimal points, arithmetic, comparisons,
        // boolean logic, quotes, parens, word chars (for math functions), and commas
        if (!/^[\w\s.+\-*/<>=!&|"'(),]+$/.test(cleaned)) {
            throw new Error('Unsafe expression');
        }
        // Reject any identifiers that aren't known math functions or boolean literals
        const allowedWords = new Set([...YantraEngine.MATH_FUNC_NAMES, 'true', 'false']);
        const words = cleaned.match(/[a-zA-Z_]\w*/g) || [];
        for (const word of words) {
            if (!allowedWords.has(word)) {
                throw new Error('Unsafe expression');
            }
        }
        const fn = new Function(
            'sin', 'cos', 'tan', 'abs', 'sqrt', 'pow', 'min', 'max',
            'floor', 'ceil', 'round', 'PI', 'E',
            `"use strict"; return (${cleaned});`
        );
        return Boolean(fn(
            Math.sin, Math.cos, Math.tan, Math.abs, Math.sqrt, Math.pow,
            Math.min, Math.max, Math.floor, Math.ceil, Math.round,
            Math.PI, Math.E
        ));
    }

    private _extractParamIds(rule: string, parameters: YantraParameter[]): string[] {
        const names = new Set(rule.match(YantraEngine.NAME_PATTERN) || []);
        return parameters
            .filter(p => names.has(p.id))
            .map(p => p.id);
    }

    /**
     * Requests a backend render for the cartridge via the configured API.
     * Internally this constructs the same payload that the Studio frontend uses.
     */
    public async render(cartridge: YantraCartridge, options: RenderOptions): Promise<RenderResult> {
        const slug = cartridge.manifest.project.slug;
        const url = `${this.apiBase}/api/projects/${slug}/render`;

        const payload = {
            mode: options.mode,
            params: options.params || {},
            parts: options.parts || [],
            colors: options.colors || {}
        };

        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(`Render failed (${res.status}): ${errData.error || res.statusText}`);
        }

        const data = await res.json();
        return {
            url: `${this.apiBase}${data.url}`,
            logs: data.logs || ''
        };
    }

    /**
     * Retrieves default parameters for a cartridge
     */
    public getDefaultParams(cartridge: YantraCartridge): Record<string, any> {
        const params: Record<string, any> = {};
        for (const p of cartridge.manifest.parameters) {
            params[p.id] = p.default;
        }
        return params;
    }
}
