-- Trusted test driver. The fixture receives only the projected guest environment.
local path, version = arg[1], arg[2]
local env = {}
for index = 3, #arg do
    local name, members = arg[index]:match("^(%w+):(.+)$")
    local stock = name == "base" and _G or assert(_G[name])
    local target = name == "base" and env or {}
    for member in members:gmatch("[^,]+") do
        target[member] = assert(stock[member], name .. "." .. member)
    end
    if name == "string" then
        -- The stock string metatable refers to the original library table.
        debug.getmetatable("").__index = target
    end
    if name ~= "base" then env[name] = target end
end
env._G = env
assert(env._VERSION == version)
assert(string.packsize("j") == 8 and string.packsize("n") == 8)
assert(math.maxinteger == 0x7fffffffffffffff and 1.0 + 2.0 ^ -52 > 1.0)
assert(1.0 + 2.0 ^ -53 == 1.0)
assert(loadfile(path, "t", env))()
