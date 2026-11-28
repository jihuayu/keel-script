import { createNode, isAssignable } from './ast.mjs';
import { LuaParseError, positionAt } from './errors.mjs';
import { TokenType, tokenize } from './lexer.mjs';

export { LuaParseError, LuaSyntaxError } from './errors.mjs';

const MAX_LOCAL_VARIABLES = 200;
const MAX_FUNCTION_DEPTH = 200;

const BINARY_OPERATORS = new Map([
    ['+', { left: 10, right: 10 }],
    ['-', { left: 10, right: 10 }],
    ['*', { left: 11, right: 11 }],
    ['%', { left: 11, right: 11 }],
    ['/', { left: 11, right: 11 }],
    ['//', { left: 11, right: 11 }],
    ['^', { left: 14, right: 13 }],
    ['&', { left: 6, right: 6 }],
    ['|', { left: 4, right: 4 }],
    ['~', { left: 5, right: 5 }],
    ['<<', { left: 7, right: 7 }],
    ['>>', { left: 7, right: 7 }],
    ['..', { left: 9, right: 8 }],
    ['==', { left: 3, right: 3 }],
    ['<', { left: 3, right: 3 }],
    ['<=', { left: 3, right: 3 }],
    ['~=', { left: 3, right: 3 }],
    ['>', { left: 3, right: 3 }],
    ['>=', { left: 3, right: 3 }],
    ['and', { left: 2, right: 2, logical: true }],
    ['or', { left: 1, right: 1, logical: true }],
]);

const UNARY_OPERATORS = new Set(['not', '#', '-', '~']);
const UNARY_PRIORITY = 12;
const VALID_ATTRIBUTES = new Set(['const', 'close']);

function tokenEnd(token) {
    return token.span.end;
}

function tokenText(token) {
    if (token.type === TokenType.EOF) return '<eof>';
    return token.raw === '' ? String(token.value) : token.raw;
}

export class Parser {
    constructor(input, options = {}) {
        if (typeof input === 'string') {
            this.source = input;
            this.filename = options.filename ?? null;
            this.tokens = tokenize(input, { filename: this.filename });
        } else if (Array.isArray(input)) {
            this.tokens = input;
            this.source = options.source ?? '';
            this.filename = options.filename ?? null;
        } else {
            throw new TypeError('parse input must be Lua source or a token array');
        }
        if (this.tokens.length === 0 || this.tokens.at(-1).type !== TokenType.EOF) {
            throw new TypeError('Lua token stream must end with EOF');
        }
        this.index = 0;
        this.previousToken = null;
        this.functionStack = [{
            vararg: true,
            loopDepth: 0,
            depth: 0,
            kind: 'chunk',
        }];
    }

    current() {
        return this.tokens[Math.min(this.index, this.tokens.length - 1)];
    }

    peek(offset = 1) {
        return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)];
    }

    previous() {
        return this.previousToken ?? this.current();
    }

    advance() {
        const token = this.current();
        this.previousToken = token;
        if (this.index < this.tokens.length - 1) this.index += 1;
        return token;
    }

    functionContext() {
        return this.functionStack.at(-1);
    }

    error(detail, token = this.current(), code = 'parser-error') {
        throw new LuaParseError(detail, {
            filename: this.filename,
            source: this.source,
            span: token.span,
            near: tokenText(token),
            code,
        });
    }

    errorAtSpan(detail, span, code = 'parser-error') {
        throw new LuaParseError(detail, {
            filename: this.filename,
            source: this.source,
            span,
            code,
        });
    }

    expected(description, token = this.current()) {
        this.error(`${description} expected near '${tokenText(token)}'`, token, 'expected-token');
    }

    atSymbol(value, offset = 0) {
        const token = offset === 0 ? this.current() : this.peek(offset);
        return token.type === TokenType.SYMBOL && token.value === value;
    }

    atKeyword(value, offset = 0) {
        const token = offset === 0 ? this.current() : this.peek(offset);
        return token.type === TokenType.KEYWORD && token.value === value;
    }

    atName(offset = 0) {
        const token = offset === 0 ? this.current() : this.peek(offset);
        return token.type === TokenType.NAME;
    }

    matchSymbol(value) {
        if (!this.atSymbol(value)) return false;
        this.advance();
        return true;
    }

    matchKeyword(value) {
        if (!this.atKeyword(value)) return false;
        this.advance();
        return true;
    }

    expectSymbol(value) {
        if (!this.atSymbol(value)) this.expected(`'${value}'`);
        return this.advance();
    }

    expectKeyword(value) {
        if (!this.atKeyword(value)) this.expected(`'${value}'`);
        return this.advance();
    }

    expectName() {
        if (!this.atName()) this.expected('name');
        return this.advance();
    }

    isBlockTerminator(terminators) {
        if (this.current().type === TokenType.EOF) return true;
        if (terminators.has('eof')) return false;
        return this.current().type === TokenType.KEYWORD
            && terminators.has(this.current().value);
    }

    parseBlock(terminators = new Set(['eof'])) {
        const start = this.current().span.start;
        const body = [];
        while (!this.isBlockTerminator(terminators)) {
            if (this.matchSymbol(';')) continue;
            if (this.atKeyword('return')) {
                body.push(this.parseReturnStatement());
                break;
            }
            body.push(this.parseStatement());
        }
        return createNode('Block', start, this.current().span.start, { body });
    }

    parse() {
        const chunkStart = this.source.length > 0
            ? positionAt(this.source, 0)
            : this.current().span.start;
        const block = this.parseBlock(new Set(['eof']));
        const eof = this.current();
        if (eof.type !== TokenType.EOF) {
            this.error(`unexpected symbol near '${tokenText(eof)}'`, eof, 'unexpected-token');
        }
        return createNode('Chunk', chunkStart, eof.span.end, {
            body: block.body,
            vararg: true,
            source: this.source,
            filename: this.filename,
            eof: eof.span,
        });
    }

    parseStatement() {
        if (this.atKeyword('break')) return this.parseBreakStatement();
        if (this.atKeyword('do')) return this.parseDoStatement();
        if (this.atKeyword('for')) return this.parseForStatement();
        if (this.atKeyword('function')) return this.parseFunctionStatement();
        if (this.atKeyword('goto')) return this.parseGotoStatement();
        if (this.atKeyword('if')) return this.parseIfStatement();
        if (this.atKeyword('local')) return this.parseLocalStatement();
        if (this.atKeyword('repeat')) return this.parseRepeatStatement();
        if (this.atKeyword('while')) return this.parseWhileStatement();
        if (this.atSymbol('::')) return this.parseLabelStatement();
        if (this.current().type === TokenType.KEYWORD) {
            this.error(`unexpected symbol near '${tokenText(this.current())}'`);
        }
        return this.parseExpressionStatement();
    }

    parseBreakStatement() {
        const startToken = this.advance();
        if (this.functionContext().loopDepth === 0) {
            this.error('break outside a loop', startToken, 'break-outside-loop');
        }
        return createNode('BreakStatement', startToken.span.start, tokenEnd(startToken), {
            breakToken: startToken.span,
        });
    }

    parseGotoStatement() {
        const startToken = this.advance();
        const nameToken = this.expectName();
        const name = createNode('NameReference', nameToken.span.start, tokenEnd(nameToken), {
            name: nameToken.value,
        });
        return createNode('GotoStatement', startToken.span.start, tokenEnd(nameToken), {
            label: nameToken.value,
            name,
        });
    }

    parseLabelStatement() {
        const startToken = this.advance();
        const nameToken = this.expectName();
        const endToken = this.expectSymbol('::');
        return createNode('LabelStatement', startToken.span.start, tokenEnd(endToken), {
            label: nameToken.value,
            name: createNode('NameReference', nameToken.span.start, tokenEnd(nameToken), {
                name: nameToken.value,
            }),
        });
    }

    parseDoStatement() {
        const startToken = this.advance();
        const body = this.parseBlock(new Set(['end']));
        const endToken = this.expectKeyword('end');
        return createNode('DoStatement', startToken.span.start, tokenEnd(endToken), { body });
    }

    parseWhileStatement() {
        const startToken = this.advance();
        const test = this.parseExpression();
        this.expectKeyword('do');
        const body = this.parseLoopBlock(new Set(['end']));
        const endToken = this.expectKeyword('end');
        return createNode('WhileStatement', startToken.span.start, tokenEnd(endToken), {
            test,
            body,
        });
    }

    parseRepeatStatement() {
        const startToken = this.advance();
        const body = this.parseLoopBlock(new Set(['until']));
        this.expectKeyword('until');
        const test = this.parseExpression();
        return createNode('RepeatStatement', startToken.span.start, test.span.end, {
            body,
            test,
        });
    }

    parseLoopBlock(terminators) {
        const context = this.functionContext();
        context.loopDepth += 1;
        try {
            return this.parseBlock(terminators);
        } finally {
            context.loopDepth -= 1;
        }
    }

    parseIfStatement() {
        const startToken = this.advance();
        const branches = [];
        let elseBody = null;
        let test = this.parseExpression();
        this.expectKeyword('then');
        let body = this.parseBlock(new Set(['end', 'else', 'elseif']));
        branches.push(createNode('IfBranch', test.span.start, body.span.end, { test, body }));
        while (this.matchKeyword('elseif')) {
            test = this.parseExpression();
            this.expectKeyword('then');
            body = this.parseBlock(new Set(['end', 'else', 'elseif']));
            branches.push(createNode('IfBranch', test.span.start, body.span.end, { test, body }));
        }
        if (this.matchKeyword('else')) {
            elseBody = this.parseBlock(new Set(['end']));
        }
        const endToken = this.expectKeyword('end');
        return createNode('IfStatement', startToken.span.start, tokenEnd(endToken), {
            branches,
            elseBody,
        });
    }

    makeLocalName(token, attribute = null, attributeSpan = null) {
        return createNode('LocalName', token.span.start, tokenEnd(token), {
            name: token.value,
            attribute,
            attributeSpan,
            initialised: false,
        });
    }

    parseForStatement() {
        const startToken = this.advance();
        const firstName = this.expectName();
        const first = this.makeLocalName(firstName);
        if (this.matchSymbol('=')) {
            const start = this.parseExpression();
            this.expectSymbol(',');
            const limit = this.parseExpression();
            const step = this.matchSymbol(',') ? this.parseExpression() : null;
            this.expectKeyword('do');
            const body = this.parseLoopBlock(new Set(['end']));
            const endToken = this.expectKeyword('end');
            return createNode('NumericForStatement', startToken.span.start, tokenEnd(endToken), {
                variable: first,
                start,
                limit,
                step,
                body,
            });
        }

        const names = [first];
        while (this.matchSymbol(',')) {
            const token = this.expectName();
            names.push(this.makeLocalName(token));
        }
        this.expectKeyword('in');
        const expressions = this.parseExpressionList();
        this.expectKeyword('do');
        const body = this.parseLoopBlock(new Set(['end']));
        const endToken = this.expectKeyword('end');
        return createNode('GenericForStatement', startToken.span.start, tokenEnd(endToken), {
            names,
            expressions,
            body,
        });
    }

    parseLocalStatement() {
        const startToken = this.advance();
        if (this.atKeyword('function')) {
            const functionToken = this.advance();
            const nameToken = this.expectName();
            const name = this.makeLocalName(nameToken);
            const value = this.parseFunctionBody(functionToken, false);
            return createNode('LocalFunctionDeclaration', startToken.span.start, value.span.end, {
                name,
                function: value,
            });
        }

        const names = [];
        let closeAttribute = null;
        do {
            const nameToken = this.expectName();
            let attribute = null;
            let attributeSpan = null;
            if (this.matchSymbol('<')) {
                const attributeToken = this.expectName();
                if (!VALID_ATTRIBUTES.has(attributeToken.value)) {
                    this.error(`unknown attribute '${attributeToken.value}'`, attributeToken,
                        'unknown-attribute');
                }
                this.expectSymbol('>');
                attribute = attributeToken.value;
                attributeSpan = attributeToken.span;
                if (attribute === 'close') {
                    if (closeAttribute !== null) {
                        this.error('multiple to-be-closed variables in local list',
                            attributeToken, 'multiple-close-attributes');
                    }
                    closeAttribute = nameToken.value;
                }
            }
            names.push(this.makeLocalName(nameToken, attribute, attributeSpan));
        } while (this.matchSymbol(','));

        const values = this.matchSymbol('=') ? this.parseExpressionList() : [];
        const end = values.length > 0 ? values.at(-1).span.end : names.at(-1).span.end;
        return createNode('LocalStatement', startToken.span.start, end, {
            names,
            values,
        });
    }

    parseFunctionStatement() {
        const startToken = this.advance();
        const target = this.parseFunctionName();
        const method = target.method === true;
        const value = this.parseFunctionBody(startToken, method);
        return createNode('FunctionDeclaration', startToken.span.start, value.span.end, {
            target: target.node,
            method,
            function: value,
        });
    }

    parseFunctionName() {
        const firstNameToken = this.expectName();
        let node = createNode('NameExpression', firstNameToken.span.start,
            tokenEnd(firstNameToken), { name: firstNameToken.value });
        while (this.matchSymbol('.')) {
            const propertyToken = this.expectName();
            const property = createNode('NameExpression', propertyToken.span.start,
                tokenEnd(propertyToken), { name: propertyToken.value });
            node = createNode('MemberExpression', node.span.start, property.span.end, {
                object: node,
                property,
                computed: false,
                indexer: '.',
                methodAccess: false,
            });
        }
        if (this.matchSymbol(':')) {
            const propertyToken = this.expectName();
            const property = createNode('NameExpression', propertyToken.span.start,
                tokenEnd(propertyToken), { name: propertyToken.value });
            node = createNode('MemberExpression', node.span.start, property.span.end, {
                object: node,
                property,
                computed: false,
                indexer: '.',
                methodAccess: true,
            });
            return { node, method: true };
        }
        return { node, method: false };
    }

    parseFunctionBody(functionToken, isMethod) {
        if (this.functionContext().depth >= MAX_FUNCTION_DEPTH) {
            this.error('too many nested functions', functionToken, 'function-depth');
        }
        this.expectSymbol('(');
        const parameters = [];
        let vararg = false;
        if (!this.atSymbol(')')) {
            if (this.atSymbol('...')) {
                this.advance();
                vararg = true;
            } else {
                const parameterToken = this.expectName();
                parameters.push(this.makeLocalName(parameterToken));
                while (this.matchSymbol(',')) {
                    if (this.atSymbol('...')) {
                        this.advance();
                        vararg = true;
                        break;
                    }
                    const token = this.expectName();
                    parameters.push(this.makeLocalName(token));
                    if (parameters.length > MAX_LOCAL_VARIABLES) {
                        this.error('too many parameters', token, 'too-many-parameters');
                    }
                }
            }
        }
        this.expectSymbol(')');
        const context = {
            vararg,
            loopDepth: 0,
            depth: this.functionContext().depth + 1,
            kind: 'function',
        };
        this.functionStack.push(context);
        let body;
        let endToken;
        try {
            body = this.parseBlock(new Set(['end']));
            endToken = this.expectKeyword('end');
        } finally {
            this.functionStack.pop();
        }
        return createNode('FunctionExpression', functionToken.span.start, tokenEnd(endToken), {
            parameters,
            vararg,
            body,
            isMethod,
            implicitSelf: isMethod,
        });
    }

    parseReturnStatement() {
        const startToken = this.advance();
        let values = [];
        const token = this.current();
        const hasValues = !(token.type === TokenType.EOF
            || (token.type === TokenType.SYMBOL && token.value === ';')
            || (token.type === TokenType.KEYWORD
                && ['end', 'else', 'elseif', 'until'].includes(token.value)));
        if (hasValues) values = this.parseExpressionList();
        let end = values.length > 0 ? values.at(-1).span.end : tokenEnd(startToken);
        if (this.matchSymbol(';')) end = tokenEnd(this.previous());
        return createNode('ReturnStatement', startToken.span.start, end, { values });
    }

    parseExpressionStatement() {
        const first = this.parseSuffixedExpression();
        if (first.type === 'CallExpression' && !this.atSymbol(',') && !this.atSymbol('=')) {
            return createNode('CallStatement', first.span.start, first.span.end, {
                expression: first,
            });
        }
        const targets = [first];
        while (this.matchSymbol(',')) targets.push(this.parseSuffixedExpression());
        if (!this.matchSymbol('=')) {
            this.error(`syntax error near '${tokenText(this.current())}'`,
                this.current(), 'expected-assignment');
        }
        for (const target of targets) {
            if (!isAssignable(target)) {
                this.errorAtSpan('syntax error: invalid assignment target', target.span,
                    'invalid-lvalue');
            }
        }
        const values = this.parseExpressionList();
        return createNode('AssignmentStatement', first.span.start, values.at(-1).span.end, {
            targets,
            values,
        });
    }

    parseExpressionList() {
        const expressions = [this.parseExpression()];
        while (this.matchSymbol(',')) expressions.push(this.parseExpression());
        return expressions;
    }

    parseExpression(minimum = 0) {
        let expression;
        const token = this.current();
        const operator = token.type === TokenType.KEYWORD || token.type === TokenType.SYMBOL
            ? token.value
            : null;
        if (operator !== null && UNARY_OPERATORS.has(operator)) {
            this.advance();
            const argument = this.parseExpression(UNARY_PRIORITY);
            expression = createNode('UnaryExpression', token.span.start, argument.span.end, {
                operator,
                argument,
                prefix: true,
            });
        } else {
            expression = this.parseSimpleExpression();
        }

        while (true) {
            const next = this.current();
            if (next.type !== TokenType.SYMBOL && next.type !== TokenType.KEYWORD) break;
            const info = BINARY_OPERATORS.get(next.value);
            if (info === undefined || info.left <= minimum) break;
            this.advance();
            const right = this.parseExpression(info.right);
            expression = createNode(
                info.logical ? 'LogicalExpression' : 'BinaryExpression',
                expression.span.start,
                right.span.end,
                {
                    operator: next.value,
                    left: expression,
                    right,
                    precedence: info.left,
                },
            );
        }
        return expression;
    }

    parseSimpleExpression() {
        const token = this.current();
        if (token.type === TokenType.KEYWORD) {
            switch (token.value) {
                case 'nil':
                    this.advance();
                    return createNode('NilLiteral', token.span.start, tokenEnd(token), { value: null });
                case 'true':
                case 'false':
                    this.advance();
                    return createNode('BooleanLiteral', token.span.start, tokenEnd(token), {
                        value: token.value === 'true',
                    });
                case 'function': {
                    this.advance();
                    return this.parseFunctionBody(token, false);
                }
                default:
                    break;
            }
        }
        if (token.type === TokenType.INTEGER) {
            this.advance();
            return createNode('IntegerLiteral', token.span.start, tokenEnd(token), {
                value: token.value,
                integer: token.value,
                raw: token.raw,
                numericKind: 'integer',
            });
        }
        if (token.type === TokenType.FLOAT) {
            this.advance();
            return createNode('FloatLiteral', token.span.start, tokenEnd(token), {
                value: token.value,
                number: token.value,
                raw: token.raw,
                numericKind: 'float',
            });
        }
        if (token.type === TokenType.STRING) {
            return this.parseStringLiteral();
        }
        if (this.atSymbol('...')) {
            if (!this.functionContext().vararg) {
                this.error("cannot use '...' outside a vararg function", token,
                    'vararg-outside-function');
            }
            this.advance();
            return createNode('VarargExpression', token.span.start, tokenEnd(token));
        }
        if (this.atSymbol('{')) return this.parseTableConstructor();
        if (this.atName() || this.atSymbol('(')) return this.parseSuffixedExpression();
        this.error(`unexpected symbol near '${tokenText(token)}'`, token, 'unexpected-token');
        return null;
    }

    parseStringLiteral() {
        const token = this.advance();
        return createNode('StringLiteral', token.span.start, tokenEnd(token), {
            value: token.value,
            bytes: token.bytes,
            hex: token.hex,
            text: token.text,
            long: token.long,
            raw: token.raw,
        });
    }

    parseSuffixedExpression() {
        let expression;
        if (this.atName()) {
            const token = this.advance();
            expression = createNode('NameExpression', token.span.start, tokenEnd(token), {
                name: token.value,
            });
        } else if (this.atSymbol('(')) {
            const startToken = this.advance();
            const inner = this.parseExpression();
            const endToken = this.expectSymbol(')');
            expression = createNode('ParenthesizedExpression', startToken.span.start,
                tokenEnd(endToken), {
                    expression: inner,
                    parenthesized: true,
                });
        } else {
            this.error(`unexpected symbol near '${tokenText(this.current())}'`,
                this.current(), 'unexpected-token');
        }

        while (true) {
            if (this.atSymbol('[')) {
                this.advance();
                const property = this.parseExpression();
                const endToken = this.expectSymbol(']');
                expression = createNode('MemberExpression', expression.span.start,
                    tokenEnd(endToken), {
                        object: expression,
                        property,
                        computed: true,
                        indexer: '[',
                        methodAccess: false,
                    });
                continue;
            }
            if (this.matchSymbol('.')) {
                const propertyToken = this.expectName();
                const property = createNode('NameExpression', propertyToken.span.start,
                    tokenEnd(propertyToken), { name: propertyToken.value });
                expression = createNode('MemberExpression', expression.span.start,
                    property.span.end, {
                        object: expression,
                        property,
                        computed: false,
                        indexer: '.',
                        methodAccess: false,
                    });
                continue;
            }
            if (this.matchSymbol(':')) {
                const propertyToken = this.expectName();
                const property = createNode('NameExpression', propertyToken.span.start,
                    tokenEnd(propertyToken), { name: propertyToken.value });
                const callee = createNode('MemberExpression', expression.span.start,
                    property.span.end, {
                        object: expression,
                        property,
                        computed: false,
                        indexer: '.',
                        methodAccess: true,
                    });
                const call = this.parseCallArguments(callee, true);
                call.method = propertyToken.value;
                call.methodName = property;
                call.isMethod = true;
                expression = call;
                continue;
            }
            if (this.atSymbol('(') || this.atSymbol('{')
                || this.current().type === TokenType.STRING) {
                expression = this.parseCallArguments(expression, false);
                continue;
            }
            break;
        }
        return expression;
    }

    parseCallArguments(callee, isMethod) {
        let argumentsList;
        let end;
        if (this.matchSymbol('(')) {
            argumentsList = this.atSymbol(')') ? [] : this.parseExpressionList();
            const close = this.expectSymbol(')');
            end = tokenEnd(close);
        } else if (this.atSymbol('{')) {
            const table = this.parseTableConstructor();
            argumentsList = [table];
            end = table.span.end;
        } else if (this.current().type === TokenType.STRING) {
            const string = this.parseStringLiteral();
            argumentsList = [string];
            end = string.span.end;
        } else {
            this.error("function arguments expected", this.current(), 'expected-arguments');
        }
        return createNode('CallExpression', callee.span.start, end, {
            callee,
            arguments: argumentsList,
            method: null,
            methodName: null,
            isMethod,
        });
    }

    parseTableConstructor() {
        const startToken = this.expectSymbol('{');
        const fields = [];
        while (!this.atSymbol('}')) {
            if (this.current().type === TokenType.EOF) {
                this.expected("'}'", this.current());
            }
            let field;
            if (this.matchSymbol('[')) {
                const key = this.parseExpression();
                this.expectSymbol(']');
                this.expectSymbol('=');
                const value = this.parseExpression();
                field = createNode('TableField', key.span.start, value.span.end, {
                    kind: 'index',
                    key,
                    value,
                });
            } else if (this.atName() && this.peek().type === TokenType.SYMBOL
                && this.peek().value === '=') {
                const nameToken = this.advance();
                this.advance();
                const key = createNode('NameExpression', nameToken.span.start,
                    tokenEnd(nameToken), {
                        name: nameToken.value,
                        fieldKey: true,
                    });
                const value = this.parseExpression();
                field = createNode('TableField', nameToken.span.start, value.span.end, {
                    kind: 'record',
                    key,
                    name: nameToken.value,
                    value,
                });
            } else {
                const value = this.parseExpression();
                field = createNode('TableField', value.span.start, value.span.end, {
                    kind: 'list',
                    key: null,
                    value,
                });
            }
            fields.push(field);
            if (this.matchSymbol(',') || this.matchSymbol(';')) {
                if (this.atSymbol('}')) break;
                continue;
            }
            if (!this.atSymbol('}')) {
                this.error("table field separator expected", this.current(),
                    'table-separator');
            }
        }
        const endToken = this.expectSymbol('}');
        return createNode('TableExpression', startToken.span.start, tokenEnd(endToken), {
            fields,
        });
    }
}

export function parse(source, options = {}) {
    return new Parser(source, options).parse();
}

export function parseTokens(tokens, options = {}) {
    return new Parser(tokens, options).parse();
}

export const parseChunk = parse;
export const parseLua = parse;
export const LuaParser = Parser;
