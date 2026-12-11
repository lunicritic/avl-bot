const fs = require("fs/promises");
const path = require("path");
const { randomUUID } = require("crypto");
const { hash, readJson, writeJson, withLock } = require("./io");

function robloxId(value) {
  const id = String(value ?? "");
  if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) throw new Error("A valid Roblox user id is required.");
  return id;
}
function cdnUrl(value) {
  if (typeof value !== "string") throw new Error("Invalid Roblox CDN asset reference.");
  if (/^(?:\d{1,3}DAY-)?[a-f0-9]{32,64}$/i.test(value)) {
    let shard = 31;
    for (const char of value) shard ^= char.charCodeAt(0);
    return `https://t${shard % 8}.rbxcdn.com/${value}`;
  }
  const url = new URL(value);
  if (url.protocol !== "https:" || !(url.hostname === "rbxcdn.com" || url.hostname.endsWith(".rbxcdn.com"))) throw new Error("Invalid Roblox CDN host.");
  return url.toString();
}

// Do not include array order or display names in the appearance identity.
function avatarHash(avatar) {
  return hash({ ...avatar, assets: [...(avatar.assets || [])].map(({ id, currentVersionId, meta }) => ({ id, currentVersionId, meta }))
    .sort((a, b) => Number(a.id) - Number(b.id)) });
}

class AvatarService {
  constructor({ downloader, cacheDir, blender, apiKey = process.env.ROBLOX_API_KEY,
    assetApiKey = process.env.ROBLOX_ASSET_API_KEY } = {}) {
    this.downloader = downloader; this.cacheDir = cacheDir; this.blender = blender;
    this.apiKey = apiKey; this.assetApiKey = assetApiKey;
  }
  async identity(player) {
    if (player.roblox_user_id) return robloxId(player.roblox_user_id);
    if (!player.roblox_username) throw new Error("AVL player has no stored Roblox id or username. Link the player through the existing bot first.");
    const response = await this.downloader.json("https://users.roblox.com/v1/usernames/users", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ usernames: [player.roblox_username], excludeBannedUsers: false })
    });
    if (response.data?.length !== 1) throw new Error("Stored Roblox username did not resolve uniquely.");
    return robloxId(response.data[0].id);
  }
  async inspect(player) {
    const userId = await this.identity(player);
    const avatar = await this.downloader.json(`https://avatar.roblox.com/v1/users/${userId}/avatar`);
    if (!Array.isArray(avatar.assets) || !["R6", "R15"].includes(avatar.playerAvatarType)) throw new Error("Unexpected Roblox avatar response.");
    return { player, roblox_user_id: userId, avatar, avatar_hash: avatarHash(avatar), checked_at: new Date().toISOString() };
  }
  async download3d(userId, directory) {
    if (!this.apiKey) {
      const error = new Error("Set ROBLOX_API_KEY with only thumbnail:read to retrieve 3D avatars. See gfx/README.md.");
      error.code = "ROBLOX_AUTH_REQUIRED"; throw error;
    }
    let thumbnail;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        thumbnail = await this.downloader.json(`https://thumbnails.roblox.com/v1/users/avatar-3d?userId=${userId}`, {
          headers: { "x-api-key": this.apiKey }
        });
      } catch (error) {
        if ([401, 403].includes(error.status)) error.message = "Roblox denied 3D-avatar access. Check ROBLOX_API_KEY, thumbnail:read, key expiry and IP restrictions.";
        throw error;
      }
      if (thumbnail.state === "Completed" && thumbnail.imageUrl) break;
      if (!["Pending", "InReview"].includes(thumbnail.state)) throw new Error(`Roblox 3D avatar unavailable: ${thumbnail.state || "unknown state"}.`);
      if (attempt < 4) await this.downloader.sleep(1000 * (attempt + 1));
    }
    if (thumbnail.state !== "Completed") throw new Error("Roblox 3D avatar is still pending; retry preparation later.");
    const manifest = await this.downloader.json(cdnUrl(thumbnail.imageUrl));
    if (!manifest.obj || !manifest.mtl || !Array.isArray(manifest.textures)) throw new Error("Unsupported Roblox 3D manifest; expected OBJ, MTL and textures.");
    await fs.mkdir(directory, { recursive: true });
    const [objBytes, mtlBytes] = await Promise.all([
      this.downloader.bytes(cdnUrl(manifest.obj)), this.downloader.bytes(cdnUrl(manifest.mtl))
    ]);
    const textureFiles = new Map();
    for (const texture of manifest.textures) {
      const url = cdnUrl(texture);
      const file = `${hash(url)}.png`;
      await fs.writeFile(path.join(directory, file), await this.downloader.bytes(url));
      textureFiles.set(texture, file);
      textureFiles.set(new URL(url).pathname.split("/").pop(), file);
    }
    // External MTL paths are replaced, never followed by Blender.
    const mtl = mtlBytes.toString("utf8").split(/\r?\n/).map((line) => {
      if (!/^\s*(map_\S+|bump|disp|decal)\s/i.test(line)) return line;
      const [directive, ...parts] = line.trim().split(/\s+/);
      const source = parts.at(-1);
      const texture = textureFiles.get(source) || textureFiles.get(source.replace(/\.(png|jpg|jpeg)$/i, ""));
      if (!texture) throw new Error(`Unresolved avatar material texture: ${source}`);
      return `${directive} ${texture}`;
    }).join("\n");
    const obj = objBytes.toString("utf8").replace(/^\s*mtllib\s+.*$/gm, "");
    await fs.writeFile(path.join(directory, "avatar.obj"), `mtllib avatar.mtl\n${obj}`);
    await fs.writeFile(path.join(directory, "avatar.mtl"), mtl);
    await writeJson(path.join(directory, "roblox-3d.json"), { thumbnail, manifest });
    return path.join(directory, "avatar.obj");
  }
  async cacheItems(avatar, directory) {
    if (!this.assetApiKey) return { status: "not_requested", reason: "Assembled geometry/textures are cached. Optional raw catalog files require ROBLOX_ASSET_API_KEY (legacy-asset:manage)." };
    const items = [];
    for (const asset of avatar.assets) {
      const id = robloxId(asset.id);
      try {
        const responseFile = await this.downloader.cached(`https://apis.roblox.com/asset-delivery-api/v1/assetId/${id}`, directory,
          { headers: { "x-api-key": this.assetApiKey } });
        let file = responseFile;
        const bytes = await fs.readFile(responseFile);
        // Asset Delivery can return a location document instead of the file itself.
        if (bytes.toString("utf8", 0, 1) === "{") {
          const delivery = JSON.parse(bytes.toString("utf8"));
          const location = delivery.location || delivery.locations?.[0]?.location;
          if (!location) throw new Error("Asset delivery did not return downloadable content.");
          file = await this.downloader.cached(cdnUrl(location), directory);
        }
        items.push({ id, file, status: "cached", fetched_at: new Date().toISOString() });
      } catch (error) { items.push({ id, status: "unavailable", reason: error.message }); }
    }
    return { status: items.every((item) => item.status === "cached") ? "cached" : "partial", items };
  }
  async prepare(player, { source, rig_map, cache_items = false, refresh = false } = {}) {
    // Fetch appearance on every call; a TTL-only avatar cache can return the wrong outfit.
    const appearance = await this.inspect(player);
    if (source && source.avatar_hash !== appearance.avatar_hash) throw new Error("Source avatar_hash does not match the player's current avatar. Export the current outfit before registering it.");
    const sourcePath = source ? path.resolve(source.path) : null;
    const sourceHash = sourcePath ? hash(await fs.readFile(sourcePath)) : "roblox-3d";
    const key = hash({ pipeline: 3, avatar: appearance.avatar_hash, source: sourceHash, rig_map });
    const directory = path.join(this.cacheDir, "subjects", appearance.roblox_user_id, key);
    return withLock(directory, async () => {
      const manifestFile = path.join(directory, "subject.json");
      try {
        const cached = await readJson(manifestFile);
        if (cached.status === "ready" && !refresh) {
          await fs.access(cached.blend_path);
          if (cache_items) cached.catalog_items = await this.cacheItems(appearance.avatar, path.join(directory, "items"));
          return { ...cached, checked_at: appearance.checked_at, cached: true };
        }
      } catch (error) { if (error.code !== "ENOENT") throw error; }
      const attemptDirectory = path.join(directory, randomUUID());
      const attemptManifest = path.join(attemptDirectory, "subject.json");
      await writeJson(path.join(attemptDirectory, "appearance.json"), appearance);
      try {
        const input = sourcePath || await this.download3d(appearance.roblox_user_id, path.join(attemptDirectory, "source"));
        // Detect avatar changes while downloads were in progress.
        const after = await this.inspect(player);
        if (after.avatar_hash !== appearance.avatar_hash) throw new Error("Avatar changed during preparation; retry for a consistent outfit.");
        const result = await this.blender({ operation: "prepare_subject", source: input, rig_map: rig_map || {},
          source_kind: sourcePath ? "registered_export" : "roblox_3d", avatar: appearance.avatar,
          output: path.join(attemptDirectory, "subject.blend"), result_path: path.join(attemptDirectory, "import-result.json") }, attemptDirectory);
        const catalog = cache_items ? await this.cacheItems(appearance.avatar, path.join(directory, "items")) : null;
        const subject = { schema_version: 1, status: "ready", ...appearance, subject_id: key,
          source: sourcePath ? "registered_export" : "roblox_3d", fidelity: result.fidelity,
          controls: result.controls, blend_path: result.blend_path, catalog_items: catalog,
          manifest_path: attemptManifest, warnings: [...(result.warnings || []),
            ...(sourcePath ? [] : ["Roblox 3D thumbnails can lag an outfit change. Compare the preview with current avatar metadata; retry later if the provider is stale."])], cached: false };
        await writeJson(attemptManifest, subject);
        await writeJson(manifestFile, subject);
        return subject;
      } catch (error) {
        const report = { schema_version: 1, status: "fallback_required", ...appearance,
          code: error.code || "SUBJECT_IMPORT_UNAVAILABLE", reason: error.message,
          manifest_path: attemptManifest, fallback: "Use gfx/studio/prepare-avatar.luau, export the assembled avatar, then retry with source.path, source.avatar_hash and an explicit rig_map if needed." };
        await writeJson(attemptManifest, report);
        await writeJson(manifestFile, report);
        return report;
      }
    });
  }
}

module.exports = { AvatarService, avatarHash, cdnUrl, robloxId };
