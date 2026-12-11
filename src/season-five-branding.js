const sharp = require("sharp");
const { createHash } = require("crypto");

function teamEmojiName(name) {
  return String(name || "team").normalize("NFKD").replace(/[^a-zA-Z0-9_]/g, "").toLowerCase().slice(0, 32).padEnd(2, "_");
}

function historicalEmojiIds(data) {
  const ids = new Set();
  for (const match of data?.matches || []) {
    if (match.status !== "completed") continue;
    for (const side of ["team_a", "team_b"]) {
      const branding = match.team_branding?.[side] || (data.teams || []).find((team) => team.id === match[`${side}_id`]);
      for (const match of String(branding?.emoji || "").matchAll(/<a?:\w+:(\d+)>/g)) ids.add(match[1]);
    }
  }
  return ids;
}

async function cleanupTeamEmojis({ team, guild, data, save }) {
  if (team.emoji_refresh_pending) return;
  const historical = historicalEmojiIds(data);
  const retired = [...new Set([...(team.retired_emoji_ids || []), ...(team.status === "former" ? [team.application_emoji_id] : [])].filter(Boolean))];
  const remaining = [];
  for (const id of retired) {
    if (historical.has(id) || data.teams.some((other) => other.status !== "former" && other.application_emoji_id === id)) { remaining.push(id); continue; }
    const emoji = guild.emojis.cache?.get(id) || await guild.emojis.fetch(id).catch((error) => { if (Number(error.code) !== 10014) throw error; return null; });
    if (emoji) await emoji.delete("Remove unused AVL team emoji; completed-match emojis are preserved");
  }
  const removedApplicationEmoji = team.status === "former" && team.application_emoji_id && !remaining.includes(team.application_emoji_id);
  if (removedApplicationEmoji || JSON.stringify(remaining) !== JSON.stringify(team.retired_emoji_ids || [])) {
    await save({ retired_emoji_ids: remaining, ...(removedApplicationEmoji ? { application_emoji_id: null } : {}) });
  }
}

async function reconcileTeamBranding({ team, guild, resolveIcon, fetchBuffer, save, refresh = async () => {}, data }) {
  const warnings = [];
  const source = team.icon_archive_attachment_id || team.icon_archive_message_id || team.icon_url;
  if (!source) return warnings;
  const sourceKey = createHash("sha256").update(String(source)).digest("hex");
  const emojis = await guild.emojis.fetch();
  const existing = team.application_emoji_id && emojis.get(team.application_emoji_id);
  const role = team.discord_role_id && await guild.roles.fetch(team.discord_role_id);
  const needsEmoji = !existing || team.application_emoji_source !== sourceKey;
  const needsRoleIcon = guild.features.includes("ROLE_ICONS") && role &&
    (!role.icon || team.application_role_icon_source !== sourceKey);
  let buffer;
  if (needsEmoji || needsRoleIcon) {
    const url = await resolveIcon(team);
    if (!url) throw new Error("The archived team icon is unavailable.");
    // Discord emoji and role icons have a 256 KiB limit. A static square PNG also
    // accepts uploads in formats that Discord cannot use directly as role icons.
    buffer = await sharp(await fetchBuffer(url), { limitInputPixels: 40000000 }).rotate()
      .resize(128, 128, { fit: "contain", background: "#00000000" }).png().toBuffer();
  }
  if (needsEmoji) {
    try {
      const emoji = await guild.emojis.create({ attachment: buffer, name: teamEmojiName(team.name), reason: "Season V team application icon" });
      const fields = { application_emoji_id: emoji.id, application_emoji_source: sourceKey, emoji: `<:${emoji.name}:${emoji.id}>`, emoji_refresh_pending: true,
        retired_emoji_ids: [...new Set([...(team.retired_emoji_ids || []), team.application_emoji_id].filter(Boolean))] };
      await save(fields);
      const result = await refresh();
      if (result && !result.failures?.length) {
        fields.emoji_refresh_pending = false;
        await save({ emoji_refresh_pending: false });
        if (data) await cleanupTeamEmojis({ team: { ...team, ...fields }, guild, data: { ...data, teams: data.teams.map((entry) => entry.id === team.id ? { ...team, ...fields } : entry) }, save });
      }
    } catch (error) { warnings.push(`Team emoji could not be created yet: ${error.message}`); }
  } else if (existing.name !== teamEmojiName(team.name)) {
    try {
      const emoji = await existing.setName(teamEmojiName(team.name), "Season V team name changed");
      await save({ emoji: `<:${emoji.name}:${emoji.id}>` });
    } catch (error) { warnings.push(`Team emoji name could not be updated yet: ${error.message}`); }
  }
  if (needsRoleIcon) {
    try {
      await role.setIcon(buffer, "Season V team icon; role icons are available");
      await save({ application_role_icon_source: sourceKey });
    } catch (error) { warnings.push(`Team role icon could not be applied yet: ${error.message}`); }
  }
  if (!needsEmoji && team.emoji_refresh_pending) {
    const result = await refresh();
    if (result && !result.failures?.length) await save({ emoji_refresh_pending: false });
  }
  return warnings;
}

module.exports = { teamEmojiName, reconcileTeamBranding, historicalEmojiIds, cleanupTeamEmojis };
