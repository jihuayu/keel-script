# RFC-0009：多语言嵌入式脚本引擎底座（`x.script`）与零构建类型擦除 JS/TS 运行时（`x.script.ts` · 对齐 ES2026 + TypeScript 7.0）架构规范

- **RFC 编号**：0009
- **状态**：Implemented（已实装并通过 v1.0 门禁 · `x/script/` + `x/script/ts/`）
- **归属模块**：`x/script`（跨语言共享寄存器 VM、模态堆、隐藏类 IC、沙箱计费与宿主 FFI）、`x/script/ts`（Deno 风格纯类型擦除前端、ES2026 标准内建库、ESM 模块图与 Promise 微任务运行时）
- **前置与关联文档**：[`docs/DESIGN_GOALS.md`](../DESIGN_GOALS.md)、[`docs/design/v1-modal-kernel.md`](../design/v1-modal-kernel.md)（R1–R7 模态 `MemManager` 内核）、[`docs/design/coro-memory-tiers.md`](../design/coro-memory-tiers.md)

> **交付说明**：本提案构建纯 Kovar 实现的多语言嵌入式脚本引擎底座 `x.script` 与首发生产级语言前端 `x.script.ts`。`x.script.ts` 采用与 Deno / Node.js 一致的**零构建类型擦除（Type Stripping，对齐 TypeScript 5.8–7.0 `erasableSyntaxOnly` + `verbatimModuleSyntax` 默认严格 ESM 规范）**，直接解析并执行 `.ts` / `.js` / `.mjs` 与 `with { type: "json" }` 模块，运行期完整覆盖 ES6 至 **ECMAScript 2026（ES17）** 核心语法与内建标准库，全程零外部 C JS 引擎依赖、零全局 STW GC、100% 契合 Kovar 模态孤岛与有栈纤程并发架构。

---

## 1. 背景与第一性原理：为什么要在纯 Kovar 中构建 `x.script`？

在现代高并发后端、AI Agent 工具沙箱、API 网关动态策略（如边缘路由/鉴权插件）、多租户 UDF 以及游戏/工作流编排场景中，宿主服务往往需要安全、低延迟地嵌入动态脚本（首选 TypeScript/JavaScript，其次为 Lua 或 Starlark）。

然而，传统系统语言通过 C FFI 嵌入外部引擎（如 V8、QuickJS 或 Lua C API）在 Kovar v1.0 架构下存在四项根本冲突：

1. **双内存堆与跨边界拷贝税**：外部 C 引擎维护黑盒 `malloc` 堆与独立引用计数/GC，无法感知 Kovar 的 24B German `String`（`<= 23B` SSO）与请求级 `ArenaMgr`；每次宿主调用都伴随 UTF-8/UTF-16 重复分配与序列化。
2. **跨纤程字节码共享受阻**：QuickJS 的 `JSRuntime` 绑定单线程引用计数（连常量池原子串也带非原子 RC），导致十万并发连接无法零锁共享同一份已编译脚本模块，被迫按连接重复解析或加锁排队。
3. **有栈协程栈膨胀与 C 栈重入风险**：在 C 解释器深层递归栈上挂起异步 I/O，极易击穿轻量纤程栈（见 [`coro-memory-tiers.md`](../design/coro-memory-tiers.md)）且无法安全执行确定性取消清理。
4. **多脚本语言重复造轮子**：当同一套网关既支持 `.ts` 插件又支持 `.lua` / `.star` 规则时，若各自独立引入运行时，沙箱配额、隐藏类缓存、GC、源码诊断和宿主绑定代码将被迫重复维护多份。

依托 Kovar v1.0 的 **世界分级模态 `MemManager` 内核（R1–R7）**，我们可以用 100% 纯安全 Kovar 代码构建一套**跨脚本语言共享底座 `x.script`**，在其上以插件化前端与慢路径语义钩子承载 `x.script.ts`（以及后续可选的 `x.script.lua` / `x.script.star`）。

---

## 2. `x.script` 总体架构：共享物理机制，隔离语言语义

多语言虚拟机设计的最大陷阱是早年 Parrot VM 式的“大一统高层多态指令集”——试图在单条 `ADD` 或 `EQ` 指令内部塞入所有语言的隐式转换分支，导致热路径分支预测全面崩溃。

`x.script` 采用 **“物理存储与单态快路径 100% 共享 + 语言语义慢路径插件化（`LangSemantics`）”** 的双层架构：

```mermaid
flowchart LR
    subgraph Frontends["各语言独立前端 (ArenaMgr 瞬时池)"]
        TS["x.script.ts<br/>(TS 7.0 类型擦除 + ES2026 语法降级)"]
        LUA["x.script.lua (预留)<br/>(Lua 词法语法 + 1基表语法糖)"]
        STAR["x.script.star (预留)<br/>(缩进语法 + 确定性冻结子集)"]
    end

    subgraph SharedCode["跨纤程只读代码平面"]
        Mod["FrozenIsland[ScriptModule]<br/>(字节码 + 24B String 常量池 + 行列号表)"]
    end

    subgraph SharedRuntime["x.script 共享执行与内存内核 (单 Realm 独占)"]
        VM["通用寄存器 VM<br/>(控制流 + Upvalue + 挂起帧 + 单态 Shape IC)"]
        Heap["双模 Realm 对象槽池<br/>(QuotaArenaMgr 免GC模式 / 位图+Ephemeron GC)"]
        Sandbox["模态沙箱与宿主桥接<br/>(Fuel 步数账本 + std.err.isolate + HostFn)"]
    end

    subgraph LangPlugin["语言慢路径协议 (LangSemantics)"]
        Ops["真值表 / 多态算子转换 / 原型链与元表查找 / 标准库挂载"]
    end

    TS --> Mod
    LUA --> Mod
    STAR --> Mod
    Mod -->|"O(1) 零锁跨纤程复用"| VM
    VM <--> Heap
    Sandbox --> VM
    VM -.->|"仅 IC 未命中或多态慢路径回调"| Ops
    Ops --> Heap
```

### 2.1 三平面模态内存生命周期映射

| 内存平面 | 绑定 Kovar 原语 | 存放内容 | 生命周期与并发收益 |
| :--- | :--- | :--- | :--- |
| **1. 编译瞬时平面** | `ArenaMgr`（短命词法作用域） | Token 流、扁平索引 AST、作用域符号表、`ParseCheckpoint` 回溯栈 | 生成 `ScriptModule` 后直接 `arena.destroy()`，实现 **$O(1)$ 零遍历释放**全部前端中间结构 |
| **2. 共享代码平面** | `FrozenIsland[ScriptModule]` | 紧凑寄存器字节码、常量池（24B SSO `String`）、函数原型表、源码 `LineMap` | 编译完成后 `freeze(move island)` 不可逆冻结，**零对象级 RC、零锁跨核共享**给任意多工作纤程 |
| **3. 执行堆平面** | `Realm` 槽位池（`QuotaArenaMgr` 或位图 GC） | 32B 对象头表、命名属性槽、密集 `Elements` 数组、闭包 `Upvalue`、微任务队 | 解决 `LocalGcMgr` 仅能在静默期回收的限制，支持**字节码循环回边即时 GC** 与单请求配额硬熔断 |

> **关键设计抉择（为何 `Realm` 内部使用 `u32` 代际/槽位索引而非裸 `ref mut`）**：
> 根据 [`v1-modal-kernel.md`](../design/v1-modal-kernel.md) 法则 R1 与 R5，Kovar 内核的 `LocalGcMgr.collect()` 仅允许在退出 `with_mut` 且栈上零裸指针的静默期运行；而动态脚本在单次 `eval()` 循环中可能分配数百万个临时对象，必须在 VM 栈帧活跃时执行堆内回收，且宿主 API 需要将 `ScriptValue` 作为满足 `ModeCrossing` 的纯值自由传递。将 `Realm` 对象收敛为连续槽表 + `u32` 索引后，精确根集严格收敛于 `(registers, call_frames, upvalues, globals, microtasks, pinned_handles)`，**100% 免栈扫描、零 `unsafe` 悬垂风险**。

### 2.2 跨脚本语言共用底座 vs 语言专属插件边界

#### A. `x.script` 跨语言 100% 共用层（占总实现约 60%）
1. **16B 通用值表示 `ScriptValue`**：`{ tag: ValueTag, aux: u32, payload: i64 }`，统一承载 `Undefined`、`Null`、`Bool`、`Int64`（支撑精确整数与 SMI 快路径）、`Float64`、`Atom`、`String`、`Symbol`、`BigInt`、`Object`、`External`，按双 64 位寄存器纯值传递。
2. **符号驻留表 `AtomTable` 与 `ParseCheckpoint`**：基于 24B German `String` 的 `AtomId(u32)` 驻留池；以及 16B `ParseCheckpoint` 零分配词法回退原语。
3. **混合对象布局（`Shape` + `Elements`）与单态内联缓存（IC）**：每个对象同时具备基于隐藏类 `Shape` 转移树的命名属性槽与连续数组段 `Elements`；IC 缓存表存放在可变 `Realm` 侧（不污染只读 `ScriptModule`），命中时所有语言共享 $O(1)$ 槽位直读。
4. **词法闭包 `Upvalue` 与轻量协程挂起帧 `SuspendedFrame`**：栈活跃期 `Open(abs_reg)`、出块 `CloseUpvalues` 拷入堆槽；帧挂起直接快照当前函数寄存器切片与 `pc`，零底层 OS/纤程栈开销支撑 Generator、`async/await` 与 Lua 协程。
5. **沙箱燃料计费、故障隔离与宿主 FFI**：循环回边/函数入口 `fuel: i64` 扣减、`max_call_depth` 与内存上限守卫、`std.err.isolate` 捕获恢复、统一行列号栈回溯格式化，以及 `HostFn` 注册与代际 `ExternalHandle` 安全桥接。

#### B. 各脚本语言独立差异层（`x.script.<lang>`，经前端编译与 `LangSemantics` 隔离）

| 语义维度 | `x.script.ts`（TypeScript 7.0 / ES2026） | `x.script.lua`（Lua 5.4 扩展方向） | `x.script.star`（Starlark 扩展方向） |
| :--- | :--- | :--- | :--- |
| **词法与语法前端** | 花括号块、ASI、正则 `/` 消歧、TS 类型原地擦除、模板字符串 | `then..end` 块、长括号字面量、多返回值栈顶区间传递 | `INDENT`/`DEDENT` 缩进词法栈、推导式、确定性子集检查 |
| **真值表（Truthiness）** | `false`/`0`/`""`/`NaN`/`null`/`undefined`/`0n` 为假；**`[]`、`{}` 为真** | **仅 `false` 与 `nil` 为假**；`0` 与 `""` 全为真 | `False`/`None`/`0`/`""` 及**空容器 `[]`、`{}` 全为假** |
| **算术与隐式转换** | IEEE-754 `f64` 为主，`"1" + 2 -> "12"`，数组 `0` 基索引 | `i64`/`f64` 双数值，`"1" + 2 -> 3`，连接专用 `..`，表 `1` 基索引 | 精确整数 + 浮点，`"1" + 2` 抛 `TypeError`，拒绝隐式转串 |
| **委托与元对象协议** | `Prototype` 原型链 + 属性描述符 `get`/`set` + `#private` 品牌 + `Proxy` | `metatable` 元表（`__index`/`__newindex`/`__add`/`__call`） | 类方法表 + `__dunder__` 算子重载；模块求值完毕自动深冻结 |
| **变量作用域规则** | 块级 `let`/`const` + TDZ 死区 + 词法/动态 `this` | 默认落入 `_ENV` 全局表，`local` 显式局部，无 TDZ | 赋值即局部绑定，改外层闭包须声明 `nonlocal` |
| **异步与内建标准库** | `Promise` 微任务队列 + ES2026 全套内建原型簇 | 对称式 `coroutine.resume/yield` + `table`/`string`/`math` | 纯同步无副作用求值 + `list`/`dict` 冻结内建集 |

---

## 3. `x.script.ts` 技术设计详述（Deno 式类型擦除 + ES2026 运行时）

### 3.1 零构建 TypeScript 7.0 类型擦除前端（Deno / Node 对齐路线）

对齐 TypeScript 6.0 / 7.0 默认的 **`strict: true` + `module: esnext` + `erasableSyntaxOnly` + `verbatimModuleSyntax`** 现代工程标准，`x.script.ts` 在前端直接擦除类型语法而不内置重量级结构化子类型检查器（静态类型检查交由开发/CI 阶段的 `tsc --noEmit`）：

1. **零 AST 开销原地擦除**：
   - 顶层与块级纯类型声明：`type Alias<T> = ...`、`interface Foo extends Bar { ... }`、`declare const/function/class/module ...` 直接经平衡括号与类型表达式扫描器跳过，不生成任何 AST 或字节码。
   - 表达式与绑定类型后缀：变量/参数/属性/返回值 `: TypeExpr`、类型谓词 `: x is T` / `asserts x is T`、类型断言 `expr as Type`、契约校验 `expr satisfies Type`、后置非空断言 `expr!`、类成员修饰符（`public`/`private`/`protected`/`readonly`/`override`/`abstract`/`declare`）全部原地剥离。
   - **函数重载与 `this` 伪参数处理**：无函数体 `{ ... }` 的连续重载声明头直接跳过；函数形参列表首位的 `this: ContextType` 伪参数在编译期精准剔除，确保实参寄存器下标零偏移。
   - **`import type` 与 `export type` 精确擦除**：`import type { A } from "./m.ts"` 整句抹除且**绝不触发 `"./m.ts"` 模块加载与副作用**；混合导入 `import { type A, runtimeFn } from "./m.ts"` 仅剔除 `type` 项；配合 `verbatimModuleSyntax` 保证单文件 100% 局部可判定。
2. **`ParseCheckpoint` 解决泛型尖括号 `<T>` 与箭头函数返回类型歧义**：
   - 面对 `fn<A, B>(x)` vs `(fn < A), (B > (x))` 以及 `(x): RetType => body` vs `cond ? (x) : label` 的前瞻冲突，解析器保存 16B `ParseCheckpoint { tok_pos, diag_mark }` 试探扫描类型参数列表，校验紧随 Token 是否为 `(`、`` ` `` 或 `=>`，失败则单指令回拨 `tok_pos` 退回比较或三元表达式，最坏复杂度严格可控。

### 3.2 现代 ECMAScript（ES6 至 ES2026）语法编译与运行时机制

1. **块级词法作用域、TDZ 与 `Upvalue` 每轮迭代独立绑定**：
   - 编译器静态分析变量是否被内层函数捕获：未捕获局部变量直接分配函数帧虚拟寄存器 `r0..rN`；被捕获变量分配 `Upvalue` 槽。
   - `let`/`const` 进入作用域前初始化为 `ValueTag.Uninitialized`（触发读取立即抛 `ReferenceError: Cannot access before initialization`）；`for (let i = 0; ...)` 在每次迭代尾部发射 `OP_CLOSE_UPVALUES` 刷新闭包绑定。
2. **类系统、ES2022 `#private` 私有槽、`static {}` 与显式资源管理 `using`**：
   - 支持 `class Derived extends Base`、`super()` / `super.prop`（依托闭包 `home_object` 槽定位静态父类原型）、getter/setter 访问器、计算属性名 `[expr]`、实例字段初始化器与 `static { ... }` 静态块。
   - **私有成员 `#field` / `#method` 与 `#x in obj`**：编译期分配模块内唯一私有键符号，存储在对象私有槽段而非公开属性表，外部 `Object.keys` / `Proxy` 完全不可见，`#x in obj` 单指令检查私有槽存在性。
   - **显式资源管理 `using` / `await using`**：块退出或异常展开时，VM 沿着帧内 `DisposeStack` 逆序调用 `[Symbol.dispose]()` 或 `await [Symbol.asyncDispose]()`；若主体与清理函数双双抛错，自动构造标准 `SuppressedError(disposeErr, bodyErr)`（`error` 与 `suppressed` 双属性）。
3. **双态 UTF-8 字符串与 32B 异构对象头（`ExoticKind`）**：
   - ASCII 字符串直接 $O(1)$ 复用 Kovar 24B `String` 字节寻址；含多字节 UTF-8 字符的字符串按 UTF-16 码元语义提供精确 `length`、`at()`、`charCodeAt()`、`codePointAt()`、`slice()` 与 ES2024 `isWellFormed()` / `toWellFormed()`。
   - 对象头显式区分 `Ordinary`、`Array`、`Closure`、`SuspendedFrame`、`PromiseObj`、`MapObj`、`SetObj`、`WeakMapObj`、`WeakSetObj`、`ArrayBufferObj`、`Uint8ArrayObj`、`Float16ArrayObj`、`ErrorObj`、`RegExpObj`、`IteratorObj`、`ProxyObj` 与 `RawJsonObj`。

### 3.3 对齐至 ES2025 / ES2026 的标准内建库清单

`x.script.ts` 原生内建以下现代标准 API，无需引入第三方 Polyfill：

- **ES2023–ES2024 核心内建**：
  - `Object.hasOwn`、`Object.groupBy`、`Map.groupBy`、`Object.entries`/`fromEntries`/`assign`/`freeze`/`is`；
  - `Array.prototype` 非变异拷贝族：`toSorted`、`toReversed`、`toSpliced`、`with`、`findLast`、`findLastIndex`、`at`、`flat`、`flatMap`；
  - `Error` 构造器 `{ cause }` 错误链、`Promise.withResolvers()`、可扩容 `ArrayBuffer`（`{ maxByteLength }`、`resize()`、`transfer()`）。
- **ES2025（第 16 版）全套实用特性**：
  - **全局 `Iterator` 与惰性算子链**：`Iterator.from()`，以及原型链惰性方法 `.map()`、`.filter()`、`.take()`、`.drop()`、`.flatMap()`、`.reduce()`、`.toArray()`、`.forEach()`、`.some()`、`.every()`、`.find()`；
  - **`Set.prototype` 七大集合代数方法**：`union`、`intersection`、`difference`、`symmetricDifference`、`isSubsetOf`、`isSupersetOf`、`isDisjointFrom`；
  - **`Promise.try(fn, ...args)`**：统一捕获同步抛错与异步返回的 Promise 入口；
  - **`RegExp.escape(str)`**：安全转义任意动态文本供正则构造使用（底层正则执行直接桥接 Kovar `std.regex` 线性时间 Thompson NFA，免疫 ReDoS）；
  - **`Float16Array`**：原生 IEEE-754 半精度 16 位浮点类型化数组视图；
  - **Import Attributes 与 JSON Modules**：支持 `import cfg from "./config.json" with { type: "json" }`。
- **ES2026（第 17 版）全部 7 项新增标准特性**：
  1. **`Array.fromAsync(asyncItems, mapfn?)`**：异步可迭代对象或 Promise 元素序列一键收集为数组；
  2. **`Error.isError(value)`**：基于底层 `ExoticKind::ErrorObj` 内部槽位 $O(1)$ 跨 Realm 精准识别真实错误实例；
  3. **`Math.sumPrecise(iterable)`**：采用 Shewchuk 精确浮点分块展开累加算法，消除 `[1e20, 1.0, -1e20]` 大数吃小数抵消误差（严格处理 `-0`、`NaN` 与 `±Infinity` 边界）；
  4. **`Uint8Array` 原生 Base64 / Hex 编解码**：`Uint8Array.fromBase64`（支持 `base64` 与 `base64url` 字母表）、`Uint8Array.fromHex`、`u8.toBase64()`、`u8.toHex()`；
  5. **`Iterator.concat(...items)`**：按序惰性串联多个可迭代源；
  6. **`JSON.parse` 源文本访问与 `JSON.rawJSON`**：`JSON.parse(text, (key, val, ctx) => ...)` 向叶节点 `reviver` 第三参数注入 `{ source }` 原始切片文本；`JSON.rawJSON(str)` 与 `JSON.isRawJSON(v)` 支持大整数/高精度十进制无损直出 JSON；
  7. **`Map` / `WeakMap` Upsert 方法**：`getOrInsert(key, defaultValue)` 与 `getOrInsertComputed(key, callbackFn)`。

---

## 4. 字节码指令集、异步微任务与安全门禁

### 4.1 紧凑寄存器字节码与异常/Dispose 展开表

每个编译后的函数 `CompiledFunc` 包含定长指令数组 `Vec[Instr]`（每条指令 `{ op: u8, a: u16, b: u16, c: u16, imm: i64 }`），分为两段：
- **`0x00..0x3F` 跨语言通用指令**：常量/寄存器加载移动、无条件/条件跳转（含回边燃料扣减）、函数调用/构造调用/方法调用、`Upvalue` 捕获取值与关闭、数组/对象快速构造、单态 `Shape` IC 属性读写、异常/Finally/`Dispose` 作用域压栈弹栈、以及 `Suspend`/`Resume` 协程帧挂起原语。
- **`0x40..0x7F` 动态语义委托指令**：算术/位运算/比较快慢路径分流、迭代器 `GetIter`/`IterNext`、私有槽读写与品牌校验、动态属性枚举与剩余属性拷贝（`CopyDataProps` 支撑 `{ a, ...rest }` 对象解构）。

### 4.2 双层事件循环与 Kovar 宿主纤程互操作

1. **同步微任务排空（`Realm.drain_microtasks()`）**：`Promise` 状态流转触发的回调推入 `Realm` 内置 FIFO 队列，在顶层脚本或宿主回调返回前循环执行至队列为空（受同一 `fuel` 燃料账本约束，防止微任务死循环耗尽 CPU）。
2. **宿主能力零反射注入**：通过 `Runtime.register_host_fn(name, arity, callback)` 向脚本暴露受控 Kovar 函数；通过 `ModuleLoader` 虚拟文件系统表或回调注入多模块 `.ts` / `.json` 源码，默认关闭一切隐式宿主文件系统与网络访问（Capability-by-Default-Deny）。

### 4.3 `.bmeta` 增量编译隔离与验收测试门禁

- **零编译税隔离**：`x/script` 与 `x/script/ts` 纯粹构建在 `std.mem`、`std.collections`、`std.text`、`std.fmt`、`std.math`、`std.regex` 与 `std.err` 公开契约之上，**对 `kovar` 编译器前端与 `libkovar_rt` C 运行时零侵入**；未导入 `x.script` 的业务工程不承担任何编译耗时或二进制体积增量。
- **全量回归门禁（`tests/fixtures/x_script_demo.kova`）**：
  1. `x.script` 多语言底座验证：使用自定义极简规则语言插件验证 `LangSemantics` 真值差异、单态 `Shape` IC 命中、燃料耗尽拦截（`QuotaExceeded` / `FuelExhausted`）、位图 + Ephemeron GC 回收与 `FrozenIsland` 跨纤程并发共享；
  2. `x.script.ts` TypeScript 7.0 类型擦除验证：覆盖 `interface`、`type`、泛型函数/类 `<T extends U>`、`import type`、重载头、`this: T` 伪参数剥离、`as`/`satisfies`/后置 `!` 与成员可见性修饰符；
  3. ES6–ES2026 全景运行验证：覆盖闭包与 TDZ、解构与展开、`class extends`/`super`/`#private` 与 `#x in obj`、`using` 资源自动释放与 `SuppressedError`、Generator `function*`/`yield`、`async`/`await` + Top-Level `await` + ESM 跨模块实时绑定 + JSON 模块 `with { type: "json" }`，以及 ES2025/ES2026 全部标志性标准库（`Iterator` 惰性链与 `Iterator.concat`、`Set` 集合代数、`Map.getOrInsert`/`getOrInsertComputed`、`Promise.try`/`withResolvers`、`Array.fromAsync`/`toSorted`、`Error.isError`、`Math.sumPrecise`、`Uint8Array` Base64/Hex、`Float16Array`、`RegExp.escape`、`JSON.parse` `context.source` 与 `JSON.rawJSON`）；
  4. 运行时零内存泄漏审计：通过 `kovar_rt_audit_live_bytes()` 与 `kovar_rt_audit_live_handles()` 严格断言脚本编译、并发执行、GC 回收与销毁全流程返回基线 `0` 泄漏。
