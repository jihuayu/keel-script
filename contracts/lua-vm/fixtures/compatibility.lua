local function members(object, names)
    local count = 0
    for key in pairs(object) do
        assert((" " .. names .. " "):find(" " .. key .. " ", 1, true), key)
        count = count + 1
    end
    local expected = 0
    for name in names:gmatch("%S+") do
        assert(object[name] ~= nil, name)
        expected = expected + 1
    end
    assert(count == expected)
end

assert(_G == _ENV and _VERSION == "Lua 5.4")
members(_G, "_G _VERSION assert error getmetatable ipairs next pairs pcall rawequal rawget rawlen rawset select setmetatable tonumber tostring type xpcall coroutine math string table utf8")
members(math, "abs acos asin atan ceil cos deg exp floor fmod huge log max maxinteger min mininteger modf pi rad sin sqrt tan tointeger type ult")
members(string, "byte char find format gmatch gsub len lower match pack packsize rep reverse sub unpack upper")
members(table, "concat insert move pack remove sort unpack")
members(utf8, "char charpattern codepoint codes len offset")
members(coroutine, "close create isyieldable resume running status wrap yield")
assert(getmetatable("").__index == string and ("").dump == nil)
assert(io == nil and os == nil and debug == nil and package == nil and require == nil)
assert(load == nil and loadfile == nil and dofile == nil and collectgarbage == nil)
assert(print == nil and warn == nil and math.random == nil and math.randomseed == nil)

local nan = 0.0 / 0.0
assert(not nil and not false and 0 and "" and nan and {})
assert(math.type(1) == "integer" and math.type(1.0) == "float")
assert(math.type(0x8000000000000000) == "integer")
assert(math.maxinteger + 1 == math.mininteger and -math.mininteger == math.mininteger)
assert(math.mininteger // -1 == math.mininteger and math.mininteger % -1 == 0)
assert(-3 // 2 == -2 and -3 % 2 == 1 and 3 % -2 == -1)
assert(math.type(6 / 2) == "float" and math.type(2 ^ 2) == "float")
assert(math.type(1 + 1.0) == "float" and math.type(4 // 2.0) == "float")
assert(1.0 / 0.0 == math.huge and nan ~= nan)
local zero = 0
assert(not pcall(function() return 1 // zero end))
assert(not pcall(function() return 1 % zero end))
assert(9007199254740993 ~= 9007199254740992.0)
assert(9007199254740993 > 9007199254740992.0)
assert(math.tointeger(3.0) == 3 and math.tointeger(3.5) == nil)
assert(math.tointeger(9223372036854775808.0) == nil)
assert("2" + 3 == 5 and "2" ~= 2 and 2 .. "a" == "2a")
assert(not pcall(function() return "2" < 3 end))
assert((8 << -2) == 2 and (2 >> -2) == 8 and (-1 >> 63) == 1)
assert((1 << 64) == 0 and (1 >> math.mininteger) == 0 and (2.0 & 3) == 2)
assert(not pcall(function() return 2.5 & 3 end))

local bytes = string.char(0x00, 0xff, 0xc3, 0xa9)
assert(#bytes == 4 and bytes:byte(1) == 0 and bytes:byte(-3) == 0xff)
assert(bytes:sub(3, 4) == utf8.char(0xe9))
assert(("ab42"):match("%d+") == "42" and ("\xff"):match("%a") == nil)
assert(("éx"):find("x", 1, true) == 3)
local unicode = utf8.char(0xe9, 0x1f600)
assert(utf8.len(unicode) == 2 and utf8.offset(unicode, 2) == 3)
assert(utf8.codepoint(unicode, 3) == 0x1f600)
local len, at = utf8.len(bytes)
assert(len == nil and at == 2 and not pcall(utf8.codepoint, bytes, 2))
for _, cp in ipairs({0xd800, 0x110000, 0x7fffffff}) do
    local encoded = utf8.char(cp)
    assert(utf8.len(encoded) == nil and utf8.len(encoded, 1, -1, true) == 1)
    assert(utf8.codepoint(encoded, 1, 1, true) == cp)
end
assert(utf8.len("\xc0\x80", 1, -1, true) == nil)
assert(utf8.len("\xc3", 1, -1, true) == nil)
assert(not pcall(utf8.char, 0x80000000))

local t = {"first", "second"}
local identity = {}
t[true], t[identity], t[0.0], t[2.0] = 1, 2, 3, "last"
assert(t[true] == 1 and t[identity] == 2 and t[{}] == nil)
assert(t[-0.0] == 3 and t[2] == "last" and rawequal(t, t) and not rawequal(t, {}))
assert(not pcall(rawset, t, nil, 1) and not pcall(rawset, t, nan, 1))
assert(t[nan] == nil)
t[1] = nil
assert(rawget(t, 1) == nil)
local border = rawlen(t)
assert((border == 0 or rawget(t, border) ~= nil) and rawget(t, border + 1) == nil)
local seen, count = {}, 0
for key, value in pairs(t) do seen[key], count = value, count + 1 end
assert(count == 4 and seen[true] == 1 and seen[identity] == 2 and seen[0] == 3 and seen[2] == "last")

local mt = {
    __index = {fallback = 5},
    __newindex = function(self, k, v) rawset(self, k, v * 2) end,
    __call = function(self, x) return self.fallback + x, nil end,
    __len = function() return 77 end,
    __add = function(a, b) assert(a == 2); return b.fallback + a end,
    __lt = function(a, b) return a.fallback < b end,
    __concat = function(a, b) return a.fallback .. b end,
    __pairs = function() return next, {custom = 8}, nil end,
    __tostring = function() return "proxy" end,
    __metatable = "locked",
}
local proxy = setmetatable({}, mt)
local function argc(...) return select("#", ...) end
assert(proxy.fallback == 5 and rawget(proxy, "fallback") == nil)
proxy.x = 3
proxy.x = 4
assert(proxy.x == 4 and #proxy == 77 and rawlen(proxy) == 0)
assert(proxy(4) == 9 and argc(proxy(4)) == 2)
assert(2 + proxy == 7 and proxy < 6 and proxy .. "x" == "5x" and tostring(proxy) == "proxy")
assert(getmetatable(proxy) == "locked" and not pcall(setmetatable, proxy, {}))
for key, value in pairs(proxy) do assert(key == "custom" and value == 8) end
local events = setmetatable({}, {__index = {__index = {x = 4}}})
assert(setmetatable({}, events).x == nil)
assert(not pcall(function()
    local loop = {}
    setmetatable(loop, {__index = loop})
    return loop.missing
end))
