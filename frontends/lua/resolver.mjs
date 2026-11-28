import { createNode, isExpandableExpression } from './ast.mjs';
import { LuaResolveError } from './errors.mjs';
import { parse } from './parser.mjs';

export { LuaResolveError, LuaSyntaxError } from './errors.mjs';

const MAX_LOCAL_VARIABLES = 200;
const MAX_UPVALUES = 255;

function contextBase(mode, site, fields = {}) {
    return {
        mode,
        multiple: mode === 'multi',
        single: mode === 'single',
        discard: mode === 'discard',
        site,
        index: fields.index ?? 0,
        last: fields.last ?? false,
        allowed: fields.allowed ?? false,
        expandable: fields.expandable ?? false,
        consumer: fields.consumer ?? 'single',
        limit: fields.limit ?? null,
        remaining: fields.remaining ?? null,
    };
}

function applyContext(node, context) {
    node.valueContext = context;
    node.context = context;
    node.resultMode = context.mode === 'multi'
        ? 'all'
        : context.mode === 'discard' ? 'discard' : 1;
    node.multiValue = context.mode === 'multi';
    node.adjustedToOne = context.mode === 'single';
    node.isMultiResult = context.mode === 'multi';
    node.isSingleResult = context.mode === 'single';
    node.isDiscarded = context.mode === 'discard';
    return node;
}

function singleContext(site) {
    return contextBase('single', site, {
        last: true,
        allowed: false,
        consumer: 'single',
    });
}

function discardContext(site) {
    return contextBase('discard', site, {
        last: true,
        allowed: false,
        consumer: 'discard',
    });
}

function valueContext(node, site, index, length, limit = null) {
    const allowed = index === length - 1;
    const expandable = isExpandableExpression(node);
    const mode = allowed && expandable ? 'multi' : 'single';
    return contextBase(mode, site, {
        index,
        last: allowed,
        allowed,
        expandable,
        consumer: limit === null ? 'open' : 'fixed',
        limit,
        remaining: limit === null ? null : Math.max(0, limit - index),
    });
}

function applyListContexts(expressions, site, limit) {
    for (let index = 0; index < expressions.length; index += 1) {
        applyContext(expressions[index],
            valueContext(expressions[index], site, index, expressions.length, limit));
    }
}

export class Resolver {
    constructor(chunk, options = {}) {
        if (chunk === null || typeof chunk !== 'object' || chunk.type !== 'Chunk') {
            throw new TypeError('resolve input must be a Lua Chunk AST');
        }
        this.chunk = chunk;
        this.options = options;
        this.filename = options.filename ?? chunk.filename ?? null;
        this.source = chunk.source ?? options.source ?? '';
        this.functions = [];
        this.globals = [];
        this.labels = [];
        this.gotos = [];
        this.nextBindingId = 1;
        this.nextUpvalueId = 1;
        this.nextFunctionId = 1;
        this.nextBlockId = 1;
        this.functionInfo = null;
    }

    error(detail, node, code = 'resolver-error') {
        throw new LuaResolveError(detail, {
            filename: this.filename,
            source: this.source,
            span: node.span,
            code,
        });
    }

    current() {
        return this.functionInfo;
    }

    createFunctionInfo(node, parent, options) {
        const info = {
            id: this.nextFunctionId++,
            kind: options.kind,
            node,
            parent,
            parentFunctionId: parent?.id ?? null,
            children: [],
            depth: parent === null ? 0 : parent.depth + 1,
            vararg: options.vararg,
            isMethod: options.isMethod ?? false,
            displayName: options.displayName ?? null,
            upvalues: [],
        captures: null,
            upvalueByKey: new Map(),
            globals: [],
            parameters: [],
            locals: [],
            blocks: [],
            labels: [],
            gotos: [],
            activeCount: 0,
            activeLocals: [],
            currentBlock: null,
            rootBlock: null,
            environment: null,
            selfParameter: null,
        };
        if (parent) parent.children.push(info);
        info.captures = info.upvalues;
        this.functions.push(info);
        return info;
    }

    createBlock(node, parent, options = {}) {
        const info = this.current();
        const block = {
            id: this.nextBlockId++,
            type: 'Scope',
            node,
            parent,
            function: info,
            entryActiveCount: info.activeCount,
            locals: [],
            labels: [],
            children: [],
            closeVariables: [],
            endLabelsIgnoreLocals: options.endLabelsIgnoreLocals ?? true,
            entryLine: node?.span.start.line ?? null,
        };
        if (parent) parent.children.push(block);
        block.parent = parent;
        info.blocks.push(block);
        if (parent === null) info.rootBlock = block;
        node.scope = block;
        return block;
    }

    enterBlock(node, parent, options = {}) {
        const info = this.current();
        const block = this.createBlock(node, parent, options);
        info.currentBlock = block;
        return block;
    }

    leaveBlock(block) {
        const info = this.current();
        if (info.activeCount < block.locals.length) {
            this.error('internal scope imbalance', block.node ?? info.node, 'scope-imbalance');
        }
        info.activeCount -= block.locals.length;
        info.activeLocals.splice(info.activeLocals.length - block.locals.length,
            block.locals.length);
        block.closeVariables = block.locals.filter(binding =>
            binding.kind === 'close').reverse();
        block.endActiveCount = info.activeCount;
        info.currentBlock = block.parent;
    }

    declareBinding(nameNode, kind, block, options = {}) {
        const info = this.current();
        if (info.activeCount >= MAX_LOCAL_VARIABLES) {
            this.error('too many local variables (limit is 200)',
                nameNode ?? info.node, 'too-many-locals');
        }
        const attribute = options.attribute ?? (kind === 'const' ? 'const'
            : kind === 'close' ? 'close' : null);
        const readonly = kind === 'const' || kind === 'close';
        const binding = {
            id: this.nextBindingId++,
            name: options.name ?? nameNode.name,
            kind,
            attribute,
            readonly,
            isReadonly: readonly,
            const: kind === 'const',
            toClose: kind === 'close',
            implicit: options.implicit ?? false,
            declaration: options.declaration ?? nameNode ?? null,
            scope: block,
            function: info,
            functionId: info.id,
            localIndex: info.locals.length,
            index: info.locals.length,
            slot: info.locals.length,
            activeIndex: info.activeCount + 1,
            captured: false,
            captureCount: 0,
            capturedBy: [],
            initialised: options.initialised ?? false,
            initializer: options.initializer ?? null,
            upvalue: null,
        };
        info.locals.push(binding);
        info.activeCount += 1;
        info.activeLocals.push(binding);
        block.locals.push(binding);
        if (nameNode) {
            nameNode.binding = binding;
            nameNode.symbol = binding;
            nameNode.scope = block;
            nameNode.initialised = binding.initialised;
        }
        return binding;
    }

    findLocal(name, block = this.current().currentBlock) {
        for (let cursor = block; cursor !== null; cursor = cursor.parent) {
            for (let index = cursor.locals.length - 1; index >= 0; index -= 1) {
                const binding = cursor.locals[index];
                if (binding.name === name) return binding;
            }
        }
        return null;
    }

    addUpvalue(info, name, source) {
        let key;
        let kind;
        let slot;
        if (source.kind === 'local') {
            key = `local:${source.binding.id}`;
            kind = 'local';
            slot = source.binding.localIndex;
        } else if (source.kind === 'upvalue') {
            key = `upvalue:${source.upvalue.id}`;
            kind = 'upvalue';
            slot = source.upvalue.index;
        } else {
            key = 'environment';
            kind = 'environment';
            slot = 0;
        }
        const existing = info.upvalueByKey.get(key);
        if (existing) return existing;
        if (info.upvalues.length >= MAX_UPVALUES) {
            this.error('too many upvalues (limit is 255)', info.node, 'too-many-upvalues');
        }
        const sourceBinding = source.kind === 'local'
            ? source.binding
            : source.kind === 'upvalue' ? source.upvalue.binding : source.binding;
        const readonly = source.kind === 'local'
            ? source.binding.readonly
            : source.kind === 'upvalue' ? source.upvalue.readonly
                : source.binding?.readonly ?? false;
        const upvalue = {
            id: this.nextUpvalueId++,
            name,
            kind,
            captureKind: kind,
            index: info.upvalues.length,
            slot,
            captureSlot: slot,
            source: source.kind === 'local' ? source.binding
                : source.kind === 'upvalue' ? source.upvalue : source.binding,
            binding: sourceBinding,
            readonly,
            isReadonly: readonly,
            readOnly: readonly,
            capture: [kind, slot],
            descriptor: { kind, slot },
            function: info,
            functionId: info.id,
            captured: false,
            capturedBy: [],
        };
        info.upvalues.push(upvalue);
        info.upvalueByKey.set(key, upvalue);
        if (source.kind === 'local') {
            source.binding.captured = true;
            source.binding.captureCount += 1;
            source.binding.capturedBy.push(info.id);
        } else if (source.kind === 'upvalue') {
            source.upvalue.captured = true;
            source.upvalue.capturedBy.push(info.id);
            if (source.upvalue.kind === 'environment' && source.upvalue.binding) {
                source.upvalue.binding.captured = true;
                source.upvalue.binding.captureCount += 1;
                source.upvalue.binding.capturedBy.push(info.id);
            }
        } else if (source.binding) {
            source.binding.captured = true;
            source.binding.captureCount += 1;
            source.binding.capturedBy.push(info.id);
            if (source.binding.upvalue) {
                source.binding.upvalue.captured = true;
                source.binding.upvalue.capturedBy.push(info.id);
            }
        }
        return upvalue;
    }

    findSourceInParent(info, name) {
        const parent = info.parent;
        if (parent === null) return null;
        const local = this.findLocal(name, parent.currentBlock);
        if (local !== null) return { kind: 'local', binding: local };
        if (parent.parent === null) {
            if (name === '_ENV') {
                return { kind: 'upvalue', upvalue: parent.upvalues[0] };
            }
            return null;
        }
        const source = this.findSourceInParent(parent, name);
        if (source === null) return null;
        const upvalue = this.addUpvalue(parent, name, source);
        return { kind: 'upvalue', upvalue };
    }

    captureName(name) {
        const info = this.current();
        const source = this.findSourceInParent(info, name);
        if (source === null) return null;
        return this.addUpvalue(info, name, source);
    }

    resolveEnvironment() {
        const info = this.current();
        const local = this.findLocal('_ENV');
        if (local !== null) return { kind: 'local', binding: local };
        if (info.parent === null) {
            const upvalue = info.upvalues[0];
            return { kind: 'upvalue', upvalue, binding: info.environment };
        }
        const upvalue = this.captureName('_ENV');
        return { kind: 'upvalue', upvalue, binding: upvalue.binding };
    }

    annotateLocalName(node, binding, resolutionKind, upvalue = null) {
        node.binding = binding;
        node.symbol = binding;
        node.upvalue = upvalue;
        node.readonly = binding?.readonly ?? false;
        node.isGlobal = false;
        node.isLocal = resolutionKind === 'local';
        node.isUpvalue = resolutionKind === 'upvalue';
        node.resolution = {
            kind: resolutionKind,
            binding,
            symbol: binding,
            upvalue,
            readonly: binding?.readonly ?? false,
            function: this.current(),
        };
    }

    annotateField(node) {
        node.binding = null;
        node.symbol = null;
        node.isGlobal = false;
        node.isLocal = false;
        node.isUpvalue = false;
        node.isField = true;
        node.resolution = {
            kind: 'field',
            name: node.name,
            readonly: true,
            function: this.current(),
        };
    }

    resolveNameExpression(node) {
        if (node.fieldKey) {
            this.annotateField(node);
            return node.resolution;
        }
        const local = this.findLocal(node.name);
        if (local !== null) {
            this.annotateLocalName(node, local, 'local');
            return node.resolution;
        }
        if (node.name === '_ENV') {
            const environment = this.resolveEnvironment();
            if (environment.kind === 'upvalue') {
                this.annotateLocalName(node, environment.binding, 'upvalue',
                    environment.upvalue);
            } else {
                this.annotateLocalName(node, environment.binding, 'local');
            }
            node.environment = environment;
            return node.resolution;
        }
        const captured = this.captureName(node.name);
        if (captured !== null) {
            this.annotateLocalName(node, captured.binding, 'upvalue', captured);
            node.readonly = captured.readonly;
            node.resolution.readonly = captured.readonly;
            return node.resolution;
        }

        const environment = this.resolveEnvironment();
        const environmentBinding = environment.binding;
        const global = {
            name: node.name,
            node,
            function: this.current(),
            functionId: this.current().id,
            environment,
            span: node.span,
        };
        this.globals.push(global);
        this.current().globals.push(global);
        node.binding = null;
        node.symbol = null;
        node.upvalue = null;
        node.environment = environment;
        node.environmentBinding = environmentBinding;
        node.envUpvalue = environment.upvalue ?? null;
        node.globalName = node.name;
        node.isGlobal = true;
        node.isLocal = false;
        node.isUpvalue = false;
        node.resolution = {
            kind: 'global',
            name: node.name,
            binding: null,
            environment,
            environmentBinding,
            readonly: false,
            function: this.current(),
        };
        return node.resolution;
    }

    markReadonly(node, binding) {
        if (binding?.readonly) {
            this.error(`attempt to assign to const variable '${binding.name}'`,
                node, 'assign-to-const');
        }
    }

    resolveTarget(node) {
        if (node.type === 'NameExpression') {
            const resolution = this.resolveNameExpression(node);
            this.markReadonly(node, node.binding);
            node.assignmentKind = resolution.kind;
            node.valueContext = contextBase('target', 'assignment-target', {
                last: true,
                consumer: 'target',
            });
            return node;
        }
        if (node.type === 'MemberExpression') {
            this.resolveExpression(node);
            node.assignmentKind = 'member';
            node.valueContext = contextBase('target', 'assignment-target', {
                last: true,
                consumer: 'target',
            });
            return node;
        }
        this.error('invalid assignment target', node, 'invalid-lvalue');
        return null;
    }

    resolveExpressionList(expressions, site, limit = null) {
        for (const expression of expressions) this.resolveExpression(expression);
        applyListContexts(expressions, site, limit);
        return expressions;
    }

    resolveSingle(node, site) {
        this.resolveExpression(node);
        applyContext(node, singleContext(site));
        return node;
    }

    resolveExpression(node) {
        // Push work in reverse order so siblings resolve left to right and
        // annotations that depend on children run after their children.
        const pending = [];
        const schedule = expression => pending.push(() => visit(expression));
        const scheduleSingle = (expression, site) => {
            pending.push(() => applyContext(expression, singleContext(site)));
            schedule(expression);
        };
        const visit = expression => {
            if (expression === null || typeof expression !== 'object') return;
            switch (expression.type) {
                case 'NilLiteral':
                case 'BooleanLiteral':
                case 'IntegerLiteral':
                case 'FloatLiteral':
                case 'StringLiteral':
                case 'VarargExpression':
                    return;
                case 'NameExpression':
                    this.resolveNameExpression(expression);
                    return;
                case 'ParenthesizedExpression':
                    pending.push(() => { expression.parenthesized = true; });
                    scheduleSingle(expression.expression, 'parenthesized');
                    return;
                case 'UnaryExpression':
                    pending.push(() => {
                        expression.resolution = { kind: 'operator', operator: expression.operator };
                    });
                    scheduleSingle(expression.argument, 'operand');
                    return;
                case 'BinaryExpression':
                case 'LogicalExpression':
                    pending.push(() => {
                        expression.resolution = { kind: 'operator', operator: expression.operator };
                    });
                    scheduleSingle(expression.right, 'operand');
                    scheduleSingle(expression.left, 'operand');
                    return;
                case 'MemberExpression':
                    pending.push(() => {
                        expression.isGlobal = false;
                        expression.resolution = {
                            kind: 'member',
                            computed: expression.computed,
                            name: expression.computed ? null : expression.property.name,
                            function: this.current(),
                        };
                    });
                    if (expression.computed) {
                        scheduleSingle(expression.property, 'member-key');
                    } else {
                        pending.push(() => this.annotateField(expression.property));
                    }
                    scheduleSingle(expression.object, 'member-object');
                    return;
                case 'CallExpression': {
                    const { callee, arguments: args } = expression;
                    pending.push(() => {
                        applyListContexts(args, 'call-arguments');
                        expression.resolution = {
                            kind: 'call',
                            method: expression.isMethod ? expression.method : null,
                            function: this.current(),
                        };
                    });
                    for (let index = args.length - 1; index >= 0; index -= 1) {
                        schedule(args[index]);
                    }
                    if (expression.isMethod && callee?.type === 'MemberExpression') {
                        pending.push(() => {
                            this.annotateField(callee.property);
                            callee.resolution = {
                                kind: 'method',
                                name: callee.property.name,
                                object: callee.object,
                                function: this.current(),
                            };
                            applyContext(callee, singleContext('method-callee'));
                        });
                        scheduleSingle(callee.object, 'method-object');
                    } else {
                        scheduleSingle(callee, 'call-callee');
                    }
                    return;
                }
                case 'TableExpression': {
                    const fields = expression.fields;
                    pending.push(() => {
                        expression.resolution = { kind: 'table', function: this.current() };
                    });
                    for (let index = fields.length - 1; index >= 0; index -= 1) {
                        const field = fields[index];
                        pending.push(() => { field.valueContext = field.value.valueContext; });
                        if (field.kind === 'record') {
                            scheduleSingle(field.value, 'table-value');
                            pending.push(() => this.annotateField(field.key));
                        } else if (field.kind === 'index') {
                            scheduleSingle(field.value, 'table-value');
                            scheduleSingle(field.key, 'table-key');
                        } else if (index === fields.length - 1) {
                            pending.push(() => applyContext(field.value, valueContext(field.value,
                                'table-constructor', index, fields.length)));
                            schedule(field.value);
                        } else {
                            scheduleSingle(field.value, 'table-constructor');
                        }
                    }
                    return;
                }
                case 'FunctionExpression':
                    this.resolveFunctionExpression(expression);
                    return;
                default:
                    this.error(`unsupported expression ${expression.type}`, expression,
                        'unsupported-expression');
            }
        };
        schedule(node);
        while (pending.length > 0) pending.pop()();
        return node;
    }

    resolveFunctionExpression(node) {
        const parent = this.current();
        const info = this.createFunctionInfo(node, parent, {
            kind: 'function',
            vararg: node.vararg,
            isMethod: node.isMethod,
        });
        const previous = this.functionInfo;
        this.functionInfo = info;
        const body = node.body;
        const root = this.enterBlock(body, null, { endLabelsIgnoreLocals: true });

        if (node.isMethod) {
            const start = node.span.start;
            const selfNode = createNode('LocalName', start, start, {
                name: 'self',
                attribute: null,
                attributeSpan: null,
                implicit: true,
                initialised: true,
            });
            selfNode.scope = root;
            const selfBinding = this.declareBinding(selfNode, 'self', root, {
                implicit: true,
                declaration: selfNode,
                initialised: true,
            });
            info.selfParameter = selfBinding;
            info.parameters.push(selfBinding);
            node.selfParameter = selfNode;
        }

        for (const parameter of node.parameters) {
            if (info.activeCount >= MAX_LOCAL_VARIABLES) {
                this.error('too many parameters', parameter, 'too-many-parameters');
            }
            const binding = this.declareBinding(parameter, 'parameter', root, {
                declaration: parameter,
                initialised: true,
            });
            info.parameters.push(binding);
        }

        this.resolveStatements(body.body, root);
        this.leaveBlock(root);
        this.resolveFunctionGotos(info);
        this.functionInfo = previous;
        node.functionId = info.id;
        node.parentFunctionId = parent.id;
        node.analysis = info;
        node.upvalues = info.upvalues;
        node.captures = info.upvalues;
        node.locals = info.locals;
        node.scope = root;
        info.currentBlock = null;
        return node;
    }

    resolveBlock(body, options = {}) {
        const parent = this.current().currentBlock;
        const block = this.enterBlock(body, parent, options);
        this.resolveStatements(body.body, block);
        if (options.condition) this.resolveSingle(options.condition, 'condition');
        this.leaveBlock(block);
        return block;
    }

    resolveStatements(statements, block) {
        for (let index = 0; index < statements.length; index += 1) {
            this.resolveStatement(statements[index], block, statements, index);
        }
    }

    resolveStatement(node, block, statements, statementIndex) {
        switch (node.type) {
            case 'LocalStatement': {
                this.resolveExpressionList(node.values, 'local', node.names.length);
                node.declared = [];
                for (let index = 0; index < node.names.length; index += 1) {
                    const name = node.names[index];
                    let kind = 'local';
                    if (name.attribute === 'const') kind = 'const';
                    else if (name.attribute === 'close') kind = 'close';
                    const binding = this.declareBinding(name, kind, block, {
                        attribute: name.attribute,
                        declaration: name,
                        initialised: true,
                    });
                    binding.hasInitializer = index < node.values.length;
                    binding.initializer = node.values[index] ?? null;
                    binding.initializerCount = node.values.length;
                    name.initialised = true;
                    name.hasInitializer = binding.hasInitializer;
                    node.declared.push(binding);
                }
                node.bindingCount = node.declared.length;
                return;
            }
            case 'LocalFunctionDeclaration': {
                const binding = this.declareBinding(node.name, 'local', block, {
                    declaration: node.name,
                    initialised: true,
                });
                binding.initializer = node.function;
                binding.hasInitializer = true;
                node.binding = binding;
                this.resolveFunctionExpression(node.function);
                return;
            }
            case 'FunctionDeclaration': {
                this.resolveTarget(node.target);
                this.resolveFunctionExpression(node.function);
                return;
            }
            case 'AssignmentStatement': {
                for (const target of node.targets) this.resolveTarget(target);
                this.resolveExpressionList(node.values, 'assignment', node.targets.length);
                node.adjust = {
                    fixedTargets: node.targets.length,
                    openLast: node.values.length > 0
                        && node.values.at(-1).valueContext.mode === 'multi',
                };
                return;
            }
            case 'CallStatement':
                this.resolveExpression(node.expression);
                applyContext(node.expression, discardContext('call-statement'));
                node.discard = true;
                return;
            case 'DoStatement':
                this.resolveBlock(node.body);
                return;
            case 'WhileStatement':
                this.resolveSingle(node.test, 'condition');
                this.resolveBlock(node.body);
                return;
            case 'RepeatStatement': {
                const body = this.enterBlock(node.body,
                    this.current().currentBlock, { endLabelsIgnoreLocals: false });
                this.resolveStatements(node.body.body, body);
                this.resolveSingle(node.test, 'condition');
                this.leaveBlock(body);
                node.repeatScope = body;
                return;
            }
            case 'IfStatement': {
                for (const branch of node.branches) {
                    this.resolveSingle(branch.test, 'condition');
                    this.resolveBlock(branch.body);
                }
                if (node.elseBody !== null) this.resolveBlock(node.elseBody);
                return;
            }
            case 'NumericForStatement': {
                this.resolveSingle(node.start, 'numeric-for-start');
                this.resolveSingle(node.limit, 'numeric-for-limit');
                if (node.step !== null) this.resolveSingle(node.step, 'numeric-for-step');
                const parent = this.current().currentBlock;
                const loopBlock = this.enterBlock(node.body, parent);
                loopBlock.loopBody = true;
                const binding = this.declareBinding(node.variable, 'local', loopBlock, {
                    declaration: node.variable,
                    initialised: true,
                });
                binding.loopVariable = true;
                binding.loopKind = 'numeric';
                binding.perIteration = true;
                node.binding = binding;
                this.resolveStatements(node.body.body, loopBlock);
                this.leaveBlock(loopBlock);
                return;
            }
            case 'GenericForStatement': {
                this.resolveExpressionList(node.expressions, 'generic-for', 4);
                const parent = this.current().currentBlock;
                const loopBlock = this.enterBlock(node.body, parent);
                loopBlock.loopBody = true;
                node.bindings = [];
                for (const name of node.names) {
                    const binding = this.declareBinding(name, 'local', loopBlock, {
                        declaration: name,
                        initialised: true,
                    });
                    binding.loopVariable = true;
                    binding.loopKind = 'generic';
                    binding.perIteration = true;
                    node.bindings.push(binding);
                }
                node.closeProtocol = true;
                node.closeValueIndex = 3;
                node.closeValue = node.expressions[3] ?? null;
                node.consumedWidth = 4;
                this.resolveStatements(node.body.body, loopBlock);
                this.leaveBlock(loopBlock);
                return;
            }
            case 'ReturnStatement':
                this.resolveExpressionList(node.values, 'return');
                node.results = {
                    fixed: node.values.length,
                    open: node.values.length > 0
                        && node.values.at(-1).valueContext.mode === 'multi',
                };
                return;
            case 'BreakStatement':
                node.resolution = { kind: 'break' };
                return;
            case 'GotoStatement':
                this.recordGoto(node, block);
                return;
            case 'LabelStatement':
                this.recordLabel(node, block, statements, statementIndex);
                return;
            default:
                this.error(`unsupported statement ${node.type}`, node,
                    'unsupported-statement');
        }
    }

    labelIsAtBlockEnd(statements, statementIndex) {
        for (let index = statementIndex + 1; index < statements.length; index += 1) {
            if (statements[index].type !== 'LabelStatement') return false;
        }
        return true;
    }

    recordLabel(node, block, statements, statementIndex) {
        for (let scope = block; scope !== null; scope = scope.parent) {
            const existing = scope.labels.find(label => label.name === node.label);
            if (existing) {
                this.error(`label '${node.label}' already defined on line ${existing.line}`,
                    node, 'duplicate-label');
            }
        }
        const endLabel = block.endLabelsIgnoreLocals
            && this.labelIsAtBlockEnd(statements, statementIndex);
        const effectiveActiveCount = endLabel
            ? block.entryActiveCount
            : this.current().activeCount;
        const label = {
            name: node.label,
            node,
            block,
            function: this.current(),
            activeCount: this.current().activeCount,
            effectiveActiveCount,
            endLabel,
            line: node.span.start.line,
            gotos: [],
        };
        block.labels.push(label);
        this.current().labels.push(label);
        this.labels.push(label);
        node.labelInfo = label;
        node.resolution = {
            kind: 'label',
            name: node.label,
            block,
            activeCount: label.activeCount,
            effectiveActiveCount,
            endLabel,
        };
    }

    recordGoto(node, block) {
        const info = {
            name: node.label,
            node,
            block,
            function: this.current(),
            activeCount: this.current().activeCount,
            line: node.span.start.line,
            resolved: false,
            target: null,
        };
        this.current().gotos.push(info);
        this.gotos.push(info);
        node.gotoInfo = info;
    }

    resolveFunctionGotos(info) {
        for (const goto of info.gotos) {
            let target = null;
            let activeCount = goto.activeCount;
            for (let block = goto.block; block !== null; block = block.parent) {
                target = block.labels.find(label => label.name === goto.name) ?? null;
                if (target !== null) break;
                activeCount = block.entryActiveCount;
            }
            if (target === null) {
                this.error(`no visible label '${goto.name}' for <goto> at line ${goto.line}`,
                    goto.node, 'undefined-label');
            }
            if (activeCount < target.effectiveActiveCount) {
                this.error(`<goto ${goto.name}> at line ${goto.line} jumps into the scope of a local`,
                    goto.node, 'goto-into-local-scope');
            }
            goto.resolved = true;
            goto.target = target;
            target.gotos.push(goto);
            goto.node.target = target.node;
            goto.node.resolution = {
                kind: 'goto',
                name: goto.name,
                target,
            };
        }
    }

    resolve() {
        if (this.chunk.resolved === true) return this.chunk;
        const root = this.createFunctionInfo(this.chunk, null, {
            kind: 'chunk',
            vararg: true,
            displayName: '<chunk>',
        });
        this.functionInfo = root;
        const environment = {
            id: this.nextBindingId++,
            name: '_ENV',
            kind: 'environment',
            attribute: null,
            readonly: false,
            const: false,
            toClose: false,
            implicit: true,
            declaration: null,
            scope: null,
            function: root,
            functionId: root.id,
            localIndex: -1,
            index: 0,
            slot: 0,
            activeIndex: 0,
            captured: false,
            captureCount: 0,
            capturedBy: [],
            initialised: true,
            initializer: null,
            upvalue: null,
        };
        root.environment = environment;
        this.chunk.environment = environment;
        this.chunk.environmentBinding = environment;
        const environmentUpvalue = {
            id: this.nextUpvalueId++,
            name: '_ENV',
            kind: 'environment',
            captureKind: 'environment',
            index: 0,
            slot: 0,
            captureSlot: 0,
            source: environment,
            binding: environment,
            readonly: false,
            isReadonly: false,
            readOnly: false,
            capture: ['environment', 0],
            descriptor: { kind: 'environment', slot: 0 },
            function: root,
            functionId: root.id,
            captured: false,
            capturedBy: [],
        };
        environment.upvalue = environmentUpvalue;
        root.upvalues.push(environmentUpvalue);
        root.upvalueByKey.set('environment', environmentUpvalue);

        const rootBlock = this.enterBlock(this.chunk, null, {
            endLabelsIgnoreLocals: true,
        });
        this.resolveStatements(this.chunk.body, rootBlock);
        this.leaveBlock(rootBlock);
        this.resolveFunctionGotos(root);

        const analysis = {
            root,
            functions: this.functions,
            globals: this.globals,
            labels: this.labels,
            gotos: this.gotos,
            upvalues: this.functions.flatMap(info => info.upvalues),
        };
        this.chunk.analysis = analysis;
        this.chunk.semantics = analysis;
        this.chunk.functions = this.functions;
        this.chunk.globals = this.globals;
        this.chunk.labels = this.labels;
        this.chunk.gotos = this.gotos;
        this.chunk.upvalues = root.upvalues;
        this.chunk.captures = root.upvalues;
        this.chunk.locals = root.locals;
        this.chunk.scope = rootBlock;
        this.chunk.functionId = root.id;
        this.chunk.resolved = true;
        root.currentBlock = null;
        return this.chunk;
    }
}

export function resolve(input, options = {}) {
    if (input !== null && typeof input === 'object' && input.type === 'Chunk') {
        return new Resolver(input, options).resolve();
    }
    if (typeof input === 'string') {
        const chunk = parse(input, options);
        return new Resolver(chunk, options).resolve();
    }
    throw new TypeError('resolve input must be Lua source or a Chunk AST');
}

export function resolveChunk(input, options = {}) {
    return resolve(input, options);
}

export function analyze(input, options = {}) {
    return resolve(input, options);
}

export const resolveAst = resolve;
export const resolveLua = resolve;
export const analyzeLua = resolve;
export const LuaResolver = Resolver;
