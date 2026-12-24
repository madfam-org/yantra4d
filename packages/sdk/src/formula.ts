/**
 * Evaluates a constraint formula without `eval` or `new Function`.
 *
 * This is the dialect of the manifest schema, and it must agree with the Studio's
 * evaluator (apps/studio/src/lib/safeFormula.ts): formula.test.ts runs both on the
 * same formulas. On top of it the SDK keeps its math functions and constants, which
 * no published manifest uses. A formula it cannot evaluate throws.
 */

export type FormulaValue = number | boolean;

type TokenType = 'number' | 'name' | 'symbol' | 'end';

interface Token {
    type: TokenType;
    text: string;
}

const MAX_LENGTH = 256;
const MAX_TOKENS = 128;
const TOKEN = /\s*(?:(\d+\.?\d*|\.\d+)|([A-Za-z_$][\w$]*)|(===|!==|<=|>=|&&|\|\||==|!=|[-+*/%<>!()?:,]))/y;

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, sqrt: Math.sqrt, pow: Math.pow,
    min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, round: Math.round,
};
const CONSTANTS: Record<string, FormulaValue> = { PI: Math.PI, E: Math.E, true: true, false: false };

const has = (object: object, name: string) => Object.prototype.hasOwnProperty.call(object, name);

function tokenize(source: string): Token[] {
    if (source.length > MAX_LENGTH) throw new Error('Formula is too long');
    const text = source.trimEnd();
    const tokens: Token[] = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < text.length) {
        const at = TOKEN.lastIndex;
        const match = TOKEN.exec(text);
        if (!match) throw new Error(`Unexpected character at ${at}`);
        const [, number, name, symbol] = match;
        if (number !== undefined) tokens.push({ type: 'number', text: number });
        else if (name !== undefined) tokens.push({ type: 'name', text: name });
        else tokens.push({ type: 'symbol', text: symbol });
        if (tokens.length > MAX_TOKENS) throw new Error('Formula has too many tokens');
    }
    tokens.push({ type: 'end', text: '' });
    return tokens;
}

class Parser {
    private readonly tokens: Token[];
    private cursor = 0;

    constructor(source: string, private readonly params: Record<string, unknown>) {
        this.tokens = tokenize(source);
    }

    parse(): FormulaValue {
        const value = this.conditional();
        if (this.tokens[this.cursor].type !== 'end') throw new Error('Unexpected trailing token');
        return value;
    }

    /** Takes the next token if it is one of these symbols, and returns it. */
    private take(...symbols: string[]): string | undefined {
        const token = this.tokens[this.cursor];
        if (token.type !== 'symbol' || !symbols.includes(token.text)) return undefined;
        this.cursor += 1;
        return token.text;
    }

    private expect(symbol: string): void {
        if (!this.take(symbol)) throw new Error(`Expected ${symbol}`);
    }

    private conditional(): FormulaValue {
        const condition = this.or();
        if (!this.take('?')) return condition;
        const whenTrue = this.conditional();
        this.expect(':');
        const whenFalse = this.conditional();
        return condition ? whenTrue : whenFalse;
    }

    private or(): FormulaValue {
        let left = this.and();
        while (this.take('||')) {
            const right = this.and();
            left = Boolean(left) || Boolean(right);
        }
        return left;
    }

    private and(): FormulaValue {
        let left = this.comparison();
        while (this.take('&&')) {
            const right = this.comparison();
            left = Boolean(left) && Boolean(right);
        }
        return left;
    }

    private comparison(): FormulaValue {
        let left = this.additive();
        for (let op = this.comparisonSymbol(); op; op = this.comparisonSymbol()) {
            const right = this.additive();
            if (op === '<') left = Number(left) < Number(right);
            else if (op === '<=') left = Number(left) <= Number(right);
            else if (op === '>') left = Number(left) > Number(right);
            else if (op === '>=') left = Number(left) >= Number(right);
            else if (op === '==' || op === '===') left = left === right;
            else left = left !== right;
        }
        return left;
    }

    private comparisonSymbol(): string | undefined {
        return this.take('<', '<=', '>', '>=', '==', '===', '!=', '!==');
    }

    private additive(): FormulaValue {
        let left = this.multiplicative();
        for (let op = this.take('+', '-'); op; op = this.take('+', '-')) {
            const right = Number(this.multiplicative());
            left = op === '+' ? Number(left) + right : Number(left) - right;
        }
        return left;
    }

    private multiplicative(): FormulaValue {
        let left = this.unary();
        for (let op = this.take('*', '/', '%'); op; op = this.take('*', '/', '%')) {
            const right = Number(this.unary());
            if (op !== '*' && right === 0) throw new Error('Division by zero');
            if (op === '*') left = Number(left) * right;
            else if (op === '/') left = Number(left) / right;
            else left = Number(left) % right;
        }
        return left;
    }

    private unary(): FormulaValue {
        if (this.take('!')) return !this.unary();
        if (this.take('-')) return -Number(this.unary());
        if (this.take('+')) return Number(this.unary());
        return this.primary();
    }

    private primary(): FormulaValue {
        if (this.take('(')) {
            const value = this.conditional();
            this.expect(')');
            return value;
        }
        const token = this.tokens[this.cursor];
        if (token.type !== 'number' && token.type !== 'name') throw new Error('Expected a value');
        this.cursor += 1;
        if (token.type === 'number') return Number(token.text);
        return this.take('(') ? this.call(token.text) : this.lookUp(token.text);
    }

    private call(name: string): number {
        if (!has(FUNCTIONS, name)) throw new Error(`Unknown function: ${name}`);
        const args: number[] = [];
        do args.push(Number(this.conditional())); while (this.take(','));
        this.expect(')');
        return FUNCTIONS[name](...args);
    }

    /** Parameters come first: 24 published cartridges have one called `floor`. */
    private lookUp(name: string): FormulaValue {
        if (!has(this.params, name)) {
            if (has(CONSTANTS, name)) return CONSTANTS[name];
            throw new Error(`Unknown name: ${name}`);
        }
        const value = this.params[name];
        if (typeof value === 'number' || typeof value === 'boolean') return value;
        const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
        if (!Number.isFinite(parsed)) throw new Error(`Not a number: ${name}`);
        return parsed;
    }
}

export function evaluateFormula(source: string, params: Record<string, unknown>): FormulaValue {
    return new Parser(source, params).parse();
}
