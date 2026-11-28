export const AST_NODE = Symbol('lua.ast.node');

const BLOCK_FOLLOW = new Set(['end', 'else', 'elseif', 'until']);

export function createNode(type, start, end, fields = {}) {
    const span = {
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
    const node = {
        type,
        kind: type,
        ...fields,
        span,
        loc: {
            start: { line: span.start.line, column: span.start.column },
            end: { line: span.end.line, column: span.end.column },
        },
    };
    Object.defineProperty(node, AST_NODE, { value: true });
    return node;
}

export function isLuaNode(value) {
    return value !== null && typeof value === 'object' && value[AST_NODE] === true;
}

export function isBlockFollowKeyword(value) {
    return BLOCK_FOLLOW.has(value);
}

export function isExpandableExpression(node) {
    return node?.type === 'CallExpression' || node?.type === 'VarargExpression';
}

export function isCallExpression(node) {
    return node?.type === 'CallExpression';
}

export function isNameExpression(node) {
    return node?.type === 'NameExpression';
}

export function isMemberExpression(node) {
    return node?.type === 'MemberExpression';
}

export function isAssignable(node) {
    return node?.type === 'NameExpression' || node?.type === 'MemberExpression';
}

export function walk(node, visitor) {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
        for (const item of node) walk(item, visitor);
        return;
    }
    if (!isLuaNode(node)) return;
    visitor(node);
    for (const [key, value] of Object.entries(node)) {
        if (key === 'span' || key === 'loc' || key === 'binding' || key === 'scope'
            || key === 'resolution' || key === 'valueContext' || key === 'semantics') {
            continue;
        }
        if (value === null || typeof value !== 'object') continue;
        walk(value, visitor);
    }
}
