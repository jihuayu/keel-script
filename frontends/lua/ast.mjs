export const AST_NODE = Symbol('lua.ast.node');

const BLOCK_FOLLOW = new Set(['end', 'else', 'elseif', 'until']);

const CHILD_KEYS = new Map(Object.entries({
    Chunk: ['body'],
    Block: ['body'],
    GotoStatement: ['name'],
    LabelStatement: ['name'],
    DoStatement: ['body'],
    WhileStatement: ['test', 'body'],
    RepeatStatement: ['body', 'test'],
    IfStatement: ['branches', 'elseBody'],
    IfBranch: ['test', 'body'],
    NumericForStatement: ['variable', 'start', 'limit', 'step', 'body'],
    GenericForStatement: ['names', 'expressions', 'body'],
    LocalFunctionDeclaration: ['name', 'function'],
    LocalStatement: ['names', 'values'],
    FunctionDeclaration: ['target', 'function'],
    ReturnStatement: ['values'],
    CallStatement: ['expression'],
    AssignmentStatement: ['targets', 'values'],
    FunctionExpression: ['parameters', 'body'],
    ParenthesizedExpression: ['expression'],
    UnaryExpression: ['argument'],
    BinaryExpression: ['left', 'right'],
    LogicalExpression: ['left', 'right'],
    MemberExpression: ['object', 'property'],
    CallExpression: ['callee', 'arguments'],
    TableExpression: ['fields'],
    TableField: ['key', 'value'],
}));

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
    const pending = [node];
    while (pending.length > 0) {
        const current = pending.pop();
        if (Array.isArray(current)) {
            for (let index = current.length - 1; index >= 0; index -= 1) {
                pending.push(current[index]);
            }
        } else if (isLuaNode(current)) {
            visitor(current);
            const keys = CHILD_KEYS.get(current.type);
            if (keys === undefined) continue;
            for (let index = keys.length - 1; index >= 0; index -= 1) {
                pending.push(current[keys[index]]);
            }
        }
    }
}
