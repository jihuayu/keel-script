# RFC-0010：跨脚本语言原生函数/对象一次绑定与双模自适应异步运行桥接（`x.script.bind`）架构规范

- **RFC 编号**：0010
- **关联工单**：Linear `KOV-254`（涵盖并扩展 `KOV-52`）
- **状态**：Implemented（已实装并通过多语言验收门禁 · `x/script/bind.kova` + `heap.kova` + `vm.kova` + `host.kova` + `x/script/ts/`）
- **归属模块**：`x/script`（跨语言共享宿主绑定层、原生对象存储与代际句柄、双模异步纤程桥接、`.d.ts` 契约生成）、`x/script/ts`（TypeScript 7.0 / ES2026 对接）
- **前置与关联文档**：[`0009-x-script-polyglot-and-ts-runtime.md`](./0009-x-script-polyglot-and-ts-runtime.md)

> **交付目标**：在 `x.script` 共享虚拟机底座上构建**“一次绑定，任意脚本语言调用（Write-Once Polyglot Host Binding）”**机制。宿主 Kovar 代码只需通过 `HostRegistry` 声明一次原生函数、原生类/对象及宿主模块，即可无缝挂载到任意实现 `LangSemantics` 的脚本运行时（如有染色的 TypeScript/ES2026，以及无 `async`/`await`/`new` 关键字的 Lua、Starlark 或规则引擎 DSL），并在严格遵守 Kovar 模态内存隔离（`!Sync` 单纤程 `Realm`）的前提下实现多纤程真并发异步执行与多帧透明自动挂起。

---

## 1. 背景与核心痛点

在 RFC-0009 落地多语言寄存器 VM 与 `x.script.ts` 之后，宿主业务在深度集成多脚本语言（例如同时提供 `.ts` 扩展插件与无染色 `.rule` / `.lua` 策略脚本）时面临四项关键挑战：

1. **宿主胶水按语言重复开发**：若绑定逻辑耦合于特定语言前端（如仅支持 JS `new Cls()` 或仅支持 ESM `import`），每新增一门脚本语言都必须重写一套类型校验、属性分发与模块导入胶水。
2. **高频调用的 `Vec[ScriptValue]` 堆分配税**：早期 `HostCallback` 在每次宿主函数调用时临时构造并销毁 `Vec[ScriptValue]`，在规则引擎热循环中产生不必要的内存抖动。
3. **原生对象生命周期与跨边界悬垂风险**：脚本持有的原生对象既可能通过 `using` / `.close()` 确定性释放，也可能被脚本遗忘直至 GC 回收，甚至可能在后台异步任务执行期间被脚本提前调用 `.close()` 或并发篡改。
4. **跨语言“函数染色（Function Coloring）”分裂**：
   - TypeScript / JavaScript 采用显式 `Promise` + `async/await` 染色模型，期望 `await Promise.all([ioA(), ioB()])` 在 Kovar 工作纤程池上并行执行；
   - Lua、Starlark 与业务规则 DSL 等“无染色（Colorless）”语言没有 `async/await` 语法，期望像调用普通同步函数一样直接拿到异步 I/O 结果，同时不能阻塞或破坏 Kovar 轻量协程栈。

---

## 2. 总体架构设计

```mermaid
flowchart TB
    subgraph HostKovar["Kovar 原生宿主代码 (一次声明)"]
        Reg["HostRegistry<br/>(全局函数 / HostModule / HostClass / 结构体反射)"]
        Dts["emit_dts()<br/>(自动导出 TypeScript 7.0 .d.ts 契约)"]
    end

    subgraph SharedVM["x.script 跨语言共享执行内核 (单纤程 Realm 独占)"]
        RegWin["零分配寄存器窗口调用<br/>(HostRegCallback: base_reg + argc)"]
        HostObj["EXOTIC_HOST_OBJECT<br/>(class_id 品牌校验 + 代际 SlotMap + Shape 原型 IC)"]
        ScopedView["零拷贝 ScopedBytes 视图<br/>(borrowed_ptr + defer 自动 detach)"]
        Dispatcher["双模异步分发器<br/>(依据 LangSemantics.async_call_mode)"]
    end

    subgraph LangModes["多语言前端语义适配"]
        TS["TsRuntime (ASYNC_MODE_PROMISE)<br/>立即返回 EXOTIC_PROMISE · 支持 Promise.all 并行"]
        Colorless["Polyglot / Rule / Lua (ASYNC_MODE_AUTO_AWAIT)<br/>SUSP_AUTO_AWAIT 多帧调用栈与 Upvalue 自动快照挂起"]
    end

    subgraph FiberPool["Kovar 隔离工作纤程池 (TaskMgr.isolated + TaskScope)"]
        Workers["并发 Worker Fibers (零 Realm 指针访问)<br/>执行纯 Kovar I/O 或计算 -> HostAsyncPacket"]
        Chan["std.sync.Channel 完成队列"]
    end

    Reg --> Dts
    Reg -->|"install_into(realm)"| RegWin
    Reg -->|"install_into(realm)"| HostObj
    RegWin --> Dispatcher
    HostObj --> Dispatcher
    Dispatcher --> TS
    Dispatcher --> Colorless
    Dispatcher -->|"spawn"| Workers
    Workers --> Chan
    Chan -->|"主纤程归并 + 3阶段 Commit + 唤醒挂起栈"| SharedVM
```

---

## 3. 五大核心子系统规范

### 3.1 编译期强类型封送与零拷贝视图（`FromScript` / `IntoScript` / `HostBytesView`）

1. **双向封送协议**：
   - 标量与安全整数校验：`bool`、`f64`、`String`（自动接入 `Realm` 字节配额账本 `reserve_arena_bytes`）、`i64` / `i32` / `u32`（严格校验 IEEE-754 `[-9007199254740991, 9007199254740991]` 精确整数边界，拒绝 `NaN`、小数与越界浮点数）。
   - 泛型容器组合子：`Option[T]`（自动映射 `null | undefined <-> None`）与 `Vec[T]`（自动映射密集脚本数组 `Array<T>`）。
   - 结构化对象与编译期反射：提供 `HostObjReader` / `HostObjBuilder`，并利用 `std.meta.fields[comptime T]()` 与 `std.meta.type_name[T]()` 在编译期零运行时开销折叠生成 `export interface <T> { ... }`。
2. **零拷贝二进制桥接**：
   - **脚本 -> 宿主（`HostBytesView`）**：直接校验并借用 `Realm` 内 `Uint8Array` / `ArrayBuffer` 切片偏移，零 `Vec[u8]` 拷贝读取字节。
   - **宿主 -> 脚本（`call_with_scoped_bytes` / `call_with_scoped_vec`）**：将宿主内存指针包装为受借用的 `ArrayBufferCell`（支持 `immutable` 只读写保护），调用结束后通过 `defer realm.detach_array_buffer(buf_oid)` 无条件剥离底层指针。即便脚本恶意将视图缓存至全局变量，返回后立即变为 `detached === true`、`byteLength === 0`，彻底杜绝悬垂指针（UAF）。

### 3.2 零分配寄存器窗口快路径与跨语言模块导出

1. **零 `Vec` 寄存器窗口调用（`HostRegCallback`）**：
   - `OP_CALL`、`OP_CALL_METHOD` 与 `OP_CONSTRUCT` 直接将当前虚拟机的寄存器窗口 `(arg_base, argc)` 传给 `HostRegCallback`，全程零临时 `Vec[ScriptValue]` 分配。
2. **跨语言统一模块表（Synthetic `LoadedModule`）**：
   - `HostRegistry.define_module("kovar:fin")` 在 `install_into(realm)` 时生成预链接、预求值的合成 `LoadedModule` 并注册至 `realm.module_by_name`。
   - ES2026 / TypeScript 可直接通过 `import { ... } from "kovar:fin"` 或 `import * as fin from "kovar:fin"` 静态导入；无 ESM 语法的脚本语言可通过 `PolyglotRuntime.enable_require_global("useModule")` 或 `resolve_host_module_namespace` 共享同一模块命名空间对象。

### 3.3 原生对象/类一次绑定（`EXOTIC_HOST_OBJECT`）

1. **双语法构造兼容**：
   - 原生类构造器同时支持带 `new` 调用（`OP_CONSTRUCT`，含 ES6 `class Sub extends NativeClass` 原型链继承）与无 `new` 工厂调用（`OP_CALL`，适配 Lua / Python / Starlark / 规则语言直接写 `LedgerAccount("alice", 100)`）。
2. **单态隐藏类缓存（Shape IC）与强品牌安全**：
   - 实例对象绑定至 `Realm.host_class_protos[class_id]` 原型，方法查找直接命中 `RegisterVm` 的 `OP_GET_PROP_IC` 原型链单态内联缓存（`CNT_IC_HITS`）；原型 Getter / Setter 在 `RegisterVm` 层直接分发，无需各脚本语言重复实现原型链遍历。
   - 每个 `HostObjectCell` 记录 `(class_id, ext_idx, ext_gen)`：跨类伪造 `this` 立即抛出 `TypeError: incompatible native host object brand`；原生结构体还可通过 `HostRef[T]`、`HostMut[T]` 与 `HostInstance[T]` 直接作为任意宿主函数的强类型入参或返回值。
3. **四重生命周期防护**：
   - 显式调用 `.close()`（幂等）与 `.isClosed` 只读访问器；
   - 原生挂载 `[Symbol.dispose]` 与 `[Symbol.asyncDispose]`，原生无缝支持 TypeScript `using` / `await using` 块级确定性析构；
   - 若实例被脚本丢弃，位图标记清扫 GC（`collect_gc`）与 `Realm.destroy()` 自动触发兜底析构回调，确保宿主内存与外部句柄 100% 零泄漏；
   - **异步借用锁（`inflight_pins`）**：当原生对象存在在途异步方法时，`inflight_pins > 0` 自动拦截同步可变方法/Setter（抛出 `TypeError` 防止数据竞争）；若在途期间调用 `.close()`，自动标记 `pending_close = true` 延迟至最后一个在途任务归并后安全析构。

### 3.4 双模自适应异步运行桥接（`ASYNC_MODE_PROMISE` vs `ASYNC_MODE_AUTO_AWAIT`）

1. **模态内存安全的跨纤程协议（`HostAsyncPacket`）**：
   - `Realm` 与 `ArenaMgr` 严格归属主执行纤程（`!Sync`）。后台任务运行在 `TaskMgr.isolated` 的 `TaskScope` 工作纤程中，仅操作纯值快照与独立状态块 `HostAsyncPacket`，通过 `std.sync.Channel` 将完成包地址回传主纤程统一封送入堆并推进微任务队列。
   - 原生对象的异步方法采用 **三阶段模型（Extract -> Concurrent Execute -> Commit）**：主纤程提取快照并加锁 `pin_host_object` -> 工作纤程无锁并发计算 -> 主纤程校验对象存活后执行 `commit` 写回状态并解锁。
2. **双模语言自适应调度（`LangSemantics.async_call_mode`）**：
   - **`ASYNC_MODE_PROMISE`（`0`，TypeScript / ES2026）**：宿主异步函数立即返回挂起的 `EXOTIC_PROMISE`，支持 `await Promise.all([...])` 将多个宿主 I/O 同时派发到多个工作纤程真并行执行。
   - **`ASYNC_MODE_AUTO_AWAIT`（`1`，Lua / Starlark / 规则 DSL 等无染色语言）**：当同步字节码帧调用标记为 `is_async` 的宿主函数且返回的 `Promise` 尚未就绪时，`RegisterVm` 自动触发 `suspend_auto_await_stack`（`SUSP_AUTO_AWAIT`），将**完整多层同步调用栈（`call_stack_pool`）、活跃寄存器切片、开放闭包 `Upvalue`（自动闭合并在恢复时重开）、`try/catch/finally` 栈及 `using` 析构栈**完整快照至堆槽并退栈让出纤程；待后台通道完成后原位恢复多层同步栈，将解包结果直接写入目标寄存器（或将异步拒绝转换为普通脚本异常交由外层同步 `try/catch` 捕获）。

---

## 4. 写集范围与验收门禁

### 4.1 涉及文件
- `x/script/bind.kova`：跨语言类型封送、`HostBytesView` / `call_with_scoped_bytes`、`HostRegistry`、`HostClassHandle`、`HostModuleHandle`、`.d.ts` 契约导出器与 `PolyglotRuntime`
- `x/script/host.kova`：`ASYNC_MODE_PROMISE` / `ASYNC_MODE_AUTO_AWAIT`、`LangSemantics.async_call_mode`、`Realm.register_host_reg_fn`
- `x/script/heap.kova`：`EXOTIC_HOST_OBJECT`、`SUSP_AUTO_AWAIT`、受借用 `ArrayBufferCell`、`HostAsyncRuntimeState`、GC 与 `Realm.destroy()` 终结器
- `x/script/vm.kova`：零分配宿主调用快路径、`EXOTIC_HOST_OBJECT` 跨语言原型访问器分发、`suspend_auto_await_stack` 多帧挂起恢复、`drive_async_until_quiescent`
- `x/script/ts/`：`TsRuntime.install_registry`、`TsSemantics.async_call_mode`、受借用只读/自动剥离 `TypedArray` 边界守卫
- `tests/fixtures/x_script_polyglot_host_test.kova`：单次绑定跨双语言全特性端到端验收套件

### 4.2 验收指标
1. 单一 `HostRegistry` 同时挂载至 `TsRuntime`（`ASYNC_MODE_PROMISE`）与无染色 `PolyglotRuntime`（`ASYNC_MODE_AUTO_AWAIT`），函数、模块、原生类、访问器、Shape IC 命中全部通过。
2. `Promise.all` 在多工作纤程上实测并发度 `>= 2`；无染色语言在多层嵌套同步函数与闭包捕获中透明挂起/恢复并支持同步 `try/catch` 捕获异步异常。
3. 显式 `.close()`、`using`、GC 清扫、在途异步延迟析构及 `ScopedBytes` 自动剥离全部零越界、零重复释放。
4. 全套测试通过常规运行、内存审计（`live_bytes_delta == 0`、`live_handles_delta == 0`）与严格 Test262 套件。
