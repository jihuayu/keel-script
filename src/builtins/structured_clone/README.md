# Structured clone

`builtins.structured_clone` implements the HTML structured clone algorithm as a
two-phase graph transform.

The implementation is intentionally graph-based: a `CloneGraph` owns nodes and
uses integer node IDs as references. This makes identity, self-cycles, mutual
cycles, and shared DAG aliases explicit instead of relying on accidental value
copying.

## API

```keel
import builtins.structured_clone.{
    CloneGraph, CloneLimits, CloneNodeKind, CloneOptions, TypedArrayKind, structured_clone,
}

let mut source = CloneGraph.new()
defer source.destroy()
let root = source.add_object()
source.set_root(root)
source.object_set(root, "self", root)

let options = CloneOptions.standard()
defer options.destroy()
let clone = structured_clone(source, options) catch |err| {
    println(err.format())
    return 1
}
defer clone.destroy()
```

`structured_serialize` and `structured_deserialize` expose the two phases.
Serialization copies every reachable value and every transfer-list item into a
`SerializedGraph`. Transfer-list validation (type, duplicate, detached state)
happens before graph traversal, and source buffers are detached only after the
entire graph and all transfer-only buffers have serialized successfully.

`structured_clone` detaches source buffers after both phases succeed.
`structured_clone_default` is a convenience wrapper with the standard limits
and an empty transfer list.

## Supported values

- primitives: undefined, null, booleans, numbers, bigints, and strings;
- arrays and ordinary objects, including holes and cycles;
- `Map`, `Set`, `Date`, `RegExp`, and `Error` (name, message, cause);
- `ArrayBuffer` and typed-array views with shared backing-buffer identity;
- transfer-list ownership for `ArrayBuffer` values.

Functions, symbols, host handles, detached buffers, and unknown graph shapes
are rejected with a `CloneError`. Unsupported values use the
`DataCloneError` name; depth and allocation limits use `RangeError`.

The node model mirrors the primitive tags and object kinds in `x.script`. This
package deliberately does not patch `x/**`; hosts can bridge `Realm` values at
the graph boundary. The current `x.script` heap has no Date exotic cell, so the
graph model carries Date time values directly.

## Verification

```sh
bash tests/dwu/117/run_tests.sh
```

The runner builds an isolated Keel project, checks formatting, runs the suite
normally and under `--sanitize=mem`, and verifies that verification did not
change the scoped worktree.
