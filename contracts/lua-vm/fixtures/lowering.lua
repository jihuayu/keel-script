local function same(expected, ...)
    local got = table.pack(...)
    assert(got.n == expected.n)
    for i = 1, got.n do assert(rawequal(got[i], expected[i])) end
end

local function empty() end
local function many() return "a", nil, "c", nil end
local function rest(a, ...) return a, ... end
local function echo(...) return ... end
same({n = 0}, empty())
same({n = 1}, (empty()))
same({n = 4, "a", nil, "c"}, many())
same({n = 2, "head", "a"}, echo("head", (many())))
same({n = 6, "a", "head", "a", nil, "c"}, echo(many(), "head", many()))
same({n = 4, "a", nil, "c"}, rest(many()))
same({n = 1}, rest())
local a, b, c, d = many(), many()
same({n = 4, "a", "a", nil, "c"}, a, b, c, d)
local x, y = empty()
same({n = 2}, x, y)
local result = {many(), "head", many(), tag = "stop"}
-- Only the last syntactic field can expand, and keyed fields are scalar.
assert(result[1] == "a" and result[2] == "head" and result[3] == "a" and result[5] == nil)
result = {tag = "open", many()}
assert(result[1] == "a" and result[2] == nil and result[3] == "c")
local function parenthesized(...) return (...) end
same({n = 1}, parenthesized(nil, "extra"))
assert(select("#", pcall(empty)) == 1)
same({n = 5, true, "a", nil, "c"}, pcall(many))
same({n = 2, false}, pcall(function() error(nil, 0) end))

local outer = "outer"
do
    local outer = outer
    assert(outer == "outer")
    outer = "inner"
end
assert(outer == "outer")
local function bind()
    local value = 0
    return function() value = value + 1 end, function() return value end
end
local inc, get = bind()
inc()
inc()
assert(get() == 2)
local functions = {}
for i = 1, 3 do functions[i] = function() return i end end
assert(functions[1]() == 1 and functions[2]() == 2 and functions[3]() == 3)
local function environment(_ENV)
    return function() return answer end
end
assert(environment({answer = 42})() == 42 and _G.answer == nil)
local limit <const> = 50
assert((function() return limit end)() == 50)
local calls = 0
local function receiver()
    calls = calls + 1
    return {method = function(self, value) return self, value end}
end
local self, value = receiver():method(3)
assert(calls == 1 and type(self.method) == "function" and value == 3)
local idx, items = 1, {}
idx, items[idx] = 2, "old index"
assert(items[1] == "old index" and items[2] == nil)

local function recur(n, ...)
    if n == 0 then return ... end
    return recur(n - 1, ...)
end
same({n = 3, "tail", nil, 2}, recur(30000, "tail", nil, 2))
same({n = 4, true, "tail", nil, 2}, pcall(recur, 30000, "tail", nil, 2))

local reason, handled, order = {}, {}, {}
local function resource(name)
    return setmetatable({}, {__close = function(_, err)
        order[#order + 1] = name
        order[name] = err
    end})
end
local ok, error_object = xpcall(function()
    local first <close> = resource("first")
    local second <close> = resource("second")
    error(reason, 0)
end, function(err)
    assert(err == reason and #order == 0)
    return handled
end)
assert(not ok and error_object == handled)
assert(order[1] == "second" and order[2] == "first" and order.first == handled and order.second == handled)
assert(not xpcall(function() error(reason) end, function() error("handler failed") end))
local function exit_by_return()
    local value <close> = resource("return")
    return many()
end
same({n = 4, "a", nil, "c"}, exit_by_return())
assert(order[3] == "return" and order["return"] == nil)
do
    local value <close> = resource("goto")
    goto outside
end
::outside::
assert(order[4] == "goto")
local function iterate()
    return function(_, i) if i == 0 then return 1 end end, nil, 0, resource("iteration")
end
for i in iterate() do
    assert(i == 1)
    break
end
assert(order[5] == "iteration" and order.iteration == nil)
