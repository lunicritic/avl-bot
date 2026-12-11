-- FALLBACK ONLY: execute via Studio's script tool/Command Bar in a scratch place.
-- Direct thumbnail import is preferred. Roblox Studio performs avatar assembly,
-- clothing deformation and accessory welding for unsupported/blocked direct assets.
-- Set USER_ID from inspect_gfx_avatar; do not insert an authentication credential.
local USER_ID = 1
local Players = game:GetService("Players")
local HttpService = game:GetService("HttpService")
local Selection = game:GetService("Selection")

local description = Players:GetHumanoidDescriptionFromUserIdAsync(USER_ID)
local model = Players:CreateHumanoidModelFromDescriptionAsync(description, Enum.HumanoidRigType.R15)
model.Name = "AVL_GFX_" .. tostring(USER_ID)
model:PivotTo(CFrame.new(0, 5, 0))
model.Parent = workspace
local attachments = {}
local index = 0
for _, accessory in model:GetChildren() do
    if accessory:IsA("Accessory") then
        local handle = accessory:FindFirstChild("Handle")
        local weld = handle and handle:FindFirstChild("AccessoryWeld")
        if handle and weld and weld.Part1 then
            index += 1
            local name = "AVL__" .. weld.Part1.Name .. "__Accessory" .. tostring(index)
            attachments[name] = weld.Part1.Name
            handle.Name = name
        end
    end
end
local root = model:FindFirstChild("HumanoidRootPart")
if root then
    root.Transparency = 1
end
-- Select only visible geometry, avoiding the invisible root/collision geometry.
local geometry = {}
for _, object in model:GetDescendants() do
    if object:IsA("BasePart") and object.Transparency < 1 then
        object.Anchored = true
        table.insert(geometry, object)
    end
end
Selection:Set(geometry)
print(HttpService:JSONEncode({
    user_id = USER_ID,
    model = model.Name,
    accessory_body_parts = attachments,
    next_step = "Export Selection as OBJ with textures to a local folder; retain part names. Retry prepare_gfx_subject with source.path and the matching avatar_hash. Merged/deformed clothing needs a skinned GLB/FBX/BLEND source."
}))
