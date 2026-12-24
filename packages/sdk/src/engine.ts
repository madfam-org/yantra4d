import { evaluateFormula } from './formula';
import { YantraCartridge, RenderOptions, RenderResult, YantraParameter } from './types';

export interface YantraEngineOptions {
    apiBase: string; // The URL of the Yantra API backend (e.g. http://localhost:5000)
}

export interface EvaluateConstraintsOptions {
    /**
     * Leave out constraints that are only warnings. What remains is what stops a
     * render in the Studio, plus the min/max checks. Default false.
     */
    errorsOnly?: boolean;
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
     * Evaluates the constraints of a cartridge and returns violations if any, as
     * messages by parameter id. Agrees with the Studio's useConstraints hook.
     *
     * Parameters missing from `params` count with their default value. Otherwise a
     * constraint that also names one of them could not be checked.
     */
    public evaluateConstraints(
        cartridge: YantraCartridge,
        params: Record<string, any>,
        options: EvaluateConstraintsOptions = {}
    ): Record<string, string[]> {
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

        const values = this.getDefaultParams(cartridge);
        for (const [id, value] of Object.entries(params)) {
            if (value !== undefined) values[id] = value;
        }

        for (const constraint of manifest.constraints || []) {
            const formula = constraint.expression ?? constraint.rule;
            if (!formula || (options.errorsOnly && constraint.severity !== 'error')) continue;

            let holds: boolean;
            try {
                holds = Boolean(evaluateFormula(formula, values));
            } catch {
                continue; // Not a formula we can evaluate. The Studio skips it too.
            }
            if (holds) continue;

            const declared = [constraint.applies_to, constraint.affects].find(ids => ids?.length);
            const { message } = constraint;
            const text = (typeof message === 'string' ? message : message?.en) || formula;
            for (const paramId of declared || this._extractParamIds(formula, manifest.parameters)) {
                violations[paramId] = violations[paramId] || [];
                violations[paramId].push(text);
            }
        }

        return violations;
    }

    private _extractParamIds(formula: string, parameters: YantraParameter[]): string[] {
        // Whole names only: a rule about `wall_count` says nothing about `wall`.
        const names = new Set(formula.match(/[A-Za-z_$][\w$]*/g) || []);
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
