const MAX_SNIPPET = 160;

function lineText(source, offset) {
    if (typeof source !== 'string' || !Number.isInteger(offset)) return '';
    const start = source.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
    let end = source.indexOf('\n', offset);
    if (end < 0) end = source.length;
    if (source[end - 1] === '\r') end -= 1;
    const text = source.slice(start, end);
    return text.length > MAX_SNIPPET ? `${text.slice(0, MAX_SNIPPET - 3)}...` : text;
}

export class LuaSyntaxError extends SyntaxError {
    constructor(detail, options = {}) {
        const span = options.span ?? {
            start: { offset: 0, line: 1, column: 1 },
            end: { offset: 0, line: 1, column: 1 },
        };
        const location = options.filename
            ? `${options.filename}:${span.start.line}:${span.start.column}`
            : `${span.start.line}:${span.start.column}`;
        super(`${location}: ${detail}`);
        this.name = 'LuaSyntaxError';
        this.phase = options.phase ?? 'syntax';
        this.code = options.code ?? 'syntax-error';
        this.detail = detail;
        this.filename = options.filename ?? null;
        this.span = span;
        this.line = span.start.line;
        this.column = span.start.column;
        this.endLine = span.end.line;
        this.endColumn = span.end.column;
        this.offset = span.start.offset;
        this.sourceLine = options.source == null ? null : lineText(options.source, span.start.offset);
        this.near = options.near ?? null;
    }
}

export class LuaLexError extends LuaSyntaxError {
    constructor(detail, options = {}) {
        super(detail, { ...options, phase: 'lexer', code: options.code ?? 'lexer-error' });
        this.name = 'LuaLexError';
    }
}

export class LuaParseError extends LuaSyntaxError {
    constructor(detail, options = {}) {
        super(detail, { ...options, phase: 'parser', code: options.code ?? 'parser-error' });
        this.name = 'LuaParseError';
    }
}

export class LuaResolveError extends LuaSyntaxError {
    constructor(detail, options = {}) {
        super(detail, { ...options, phase: 'resolver', code: options.code ?? 'resolver-error' });
        this.name = 'LuaResolveError';
    }
}

export function makeSpan(start, end = start) {
    return {
        start: {
            offset: start.offset,
            line: start.line,
            column: start.column,
        },
        end: {
            offset: end.offset,
            line: end.line,
            column: end.column,
        },
    };
}

export function positionAt(source, offset) {
    const limit = Math.max(0, Math.min(source.length, offset));
    let line = 1;
    let lineStart = 0;
    for (let index = 0; index < limit; index += 1) {
        const code = source.charCodeAt(index);
        if (code === 10 || code === 13) {
            if (index + 1 < limit) {
                const next = source.charCodeAt(index + 1);
                if ((next === 10 || next === 13) && next !== code) index += 1;
            }
            line += 1;
            lineStart = index + 1;
        }
    }
    return { offset: limit, line, column: limit - lineStart + 1 };
}
