const fs = require("fs/promises");
const path = require("path");
const { ROOT, hash, readJson, safeId } = require("./io");
const { resolvePlayer, resolveUnique } = require("./context");
const { archivedAttachment } = require("../team-icon-archive");

class AssetRegistry {
  constructor({ root = ROOT, registryPath = path.join(root, "gfx/assets.json"), downloader, cacheDir, discordToken = process.env.DISCORD_TOKEN } = {}) {
    this.root = root; this.registryPath = registryPath; this.downloader = downloader; this.cacheDir = cacheDir;
    this.discordToken = discordToken;
  }
  async entries() {
    const registry = await readJson(this.registryPath);
    if (registry.schema_version !== 1 || !Array.isArray(registry.assets)) throw new Error("Invalid GFX asset registry.");
    const ids = new Set();
    for (const asset of registry.assets) {
      safeId(asset.id);
      if (ids.has(asset.id) || (!asset.path && !asset.url) || !asset.kind) throw new Error(`Invalid or duplicate asset ${asset.id}.`);
      ids.add(asset.id);
    }
    return registry.assets;
  }
  async describe(asset) {
    if (!asset.path) return { ...asset, availability: "remote_unchecked" };
    const file = path.resolve(this.root, asset.path);
    try { const stat = await fs.stat(file); return { ...asset, path: file, availability: stat.isFile() ? "local" : "missing" }; }
    catch (error) { if (error.code !== "ENOENT") throw error; return { ...asset, path: file, availability: "missing" }; }
  }
  async list(filter = {}) {
    return Promise.all((await this.entries()).filter((asset) => Object.entries(filter).every(([key, value]) =>
      value == null || (key === "tag" ? asset.tags?.includes(value) : asset[key] === value))).map((asset) => this.describe(asset)));
  }
  async materialize(idOrAsset) {
    const asset = typeof idOrAsset === "string"
      ? (await this.entries()).find((item) => item.id === idOrAsset) : idOrAsset;
    if (!asset) throw new Error(`Unknown GFX asset ${idOrAsset}.`);
    const resolved = await this.describe(asset);
    if (resolved.availability === "local") return resolved;
    if (!asset.url) throw new Error(`Missing local asset ${asset.id}: ${resolved.path}`);
    let source;
    let downloadUrl = asset.url;
    try { source = await this.downloader.cached(downloadUrl, path.join(this.cacheDir, "downloads")); }
    catch (error) {
      if (![403, 404].includes(error.status) || !asset.archive || !this.discordToken) throw error;
      const archive = asset.archive;
      for (const field of ["channel_id", "message_id", "attachment_id"]) {
        if (!/^\d{15,22}$/.test(String(archive[field] || ""))) throw new Error(`Invalid archived icon ${field}.`);
      }
      const message = await this.downloader.json(`https://discord.com/api/v10/channels/${archive.channel_id}/messages/${archive.message_id}`, {
        hosts: ["discord.com"], headers: { Authorization: `Bot ${this.discordToken}` }
      });
      const attachment = archivedAttachment(message, { icon_archive_attachment_id: archive.attachment_id });
      if (attachment?.id !== archive.attachment_id || !attachment.url) throw new Error("Archived team icon attachment is missing.");
      // Keep Discord's fresh signed URL for the download; never canonicalize it here.
      downloadUrl = attachment.url;
      source = await this.downloader.cached(downloadUrl, path.join(this.cacheDir, "downloads"));
    }
    const extension = path.extname(new URL(asset.url).pathname).toLowerCase();
    const suffix = /^\.[a-z0-9]{1,8}$/.test(extension) ? extension : ".bin";
    const output = `${source}${suffix}`;
    await fs.copyFile(source, output);
    return { ...asset, path: output, availability: "cached", sha256: hash(await fs.readFile(output)) };
  }
  async resolveTeam(data, query, seasonId = data.season.id) {
    const team = resolveUnique(data.teams, query, ["name"], "Team");
    const assets = await this.list({ team_id: team.id });
    const selected = assets.filter((asset) => !asset.season_id || asset.season_id === seasonId);
    const url = team.icon_url || team.logo_url || team.thumbnail_url;
    if (url) selected.unshift({ id: `${team.id}-current-logo`, kind: "logo", url, availability: "remote_unchecked", source: "league_documents.teams",
      ...(team.icon_archive_channel_id && team.icon_archive_message_id && team.icon_archive_attachment_id ? {
        archive: { channel_id: team.icon_archive_channel_id, message_id: team.icon_archive_message_id, attachment_id: team.icon_archive_attachment_id }
      } : {}) });
    return { team_id: team.id, name: team.name, colours: { primary: team.hex_color || team.brick_hex || null }, assets: selected };
  }
  async resolvePlayer(data, query) {
    const player = resolvePlayer(data, query);
    return { player, assets: (await this.list({ person_id: player.id })) };
  }
  async resolveMatch(data, context) {
    const seasonId = context.season.id;
    const registered = (await this.entries()).filter((asset) => !asset.team_id && !asset.person_id && (!asset.season_id || asset.season_id === seasonId) &&
      (!asset.stage_type || asset.stage_type === context.match.stage_type) && (!asset.round_number || Number(asset.round_number) === Number(context.match.round_number)));
    if (seasonId === data.season.id) {
      for (const [kind, value] of [["banner", data.season.banner_image], ["league_logo", data.season.icon_image],
        ["round_header", data.season.round_header_images?.[context.match.stage_type]?.[context.match.round_number]]]) {
        if (value?.path || value?.url) registered.push({ id: `season-${kind}`, kind, ...value, source: "league_documents.season" });
      }
    }
    const common = await Promise.all(registered.map((asset) => this.describe(asset)));
    const teams = await Promise.all(context.teams.filter((team) => team && !team.unresolved).map(async (team) => {
      const result = await this.resolveTeam(data, team.id, seasonId);
      // A historical logo must not silently become the team's new logo.
      if (team.branding_source === "completed_match_snapshot") {
        result.assets = result.assets.filter((asset) => asset.id !== `${team.id}-current-logo`);
        if (team.icon_url) result.assets.unshift({ id: `${team.id}-match-logo`, kind: "logo", url: team.icon_url,
          availability: "remote_unchecked", source: "completed_match_snapshot" });
      }
      result.name = team.name;
      result.colours.primary = team.hex_color || team.brick_hex || null;
      return result;
    }));
    const references = context.references.map((ref, i) => ({ id: `match-reference-${i}`, kind: "reference", ...ref, availability: "remote_unchecked" }));
    return { schema_version: 1, match_id: context.match.id, teams, common, references,
      missing_categories: ["font", "texture", "background", "overlay", "uniform"].filter((kind) => ![...common, ...teams.flatMap((team) => team.assets)].some((asset) => asset.kind === kind && asset.availability !== "missing")) };
  }
}

module.exports = { AssetRegistry };
