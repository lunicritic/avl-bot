const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/repair-s5-panels.js [--apply] (configured Season V review/control panels, team role order and retired emoji)"); process.exit(0); }
require("dotenv").config({ quiet: true });
const fs = require("fs"), path = require("path");
const { Client } = require("pg");
const { REST, Routes } = require("discord.js");
const config = require("../src/config");
const { nameReviewPayload } = require("../src/season-five-name-review");
const { teamRoleOrderPlan } = require("../src/season-five-role-order");
const { historicalEmojiIds } = require("../src/season-five-branding");

async function main() {
  const apply = process.argv.includes("--apply");
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000,
    options: "-c default_transaction_read_only=on" });
  await db.connect();
  let documents;
  try { documents = Object.fromEntries((await db.query("SELECT name,data FROM league_documents")).rows.map((row) => [row.name, row.data])); }
  finally { await db.end(); }
  const data = { ...documents, seasonTeams: documents.season_teams };
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const roles = new Map((await rest.get(Routes.guildRoles(config.discord.guildId))).map((role) => [role.id, role]));
  const order = teamRoleOrderPlan(data, roles, roles.get(config.applications.teamRoleDividerId));
  const backup = path.join(config.rootDir, "backups", `s5-panels-${Date.now()}.jsonl`);
  if (apply) fs.mkdirSync(path.dirname(backup), { recursive: true });
  if (apply) fs.appendFileSync(backup, JSON.stringify({ roles: [...roles.values()], order }) + "\n");
  if (apply && order.length) await rest.patch(Routes.guildRoles(config.discord.guildId), {
    body: order.map(({ role, position }) => ({ id: role, position })), reason: "Order enrolled AVL teams by TEAMS slot"
  });
  const reviewers = new Map(); let panels = 0;
  for (const original of documents.state.s5_name_reviews || []) {
    if (!original.message_id) continue;
    const message = await rest.get(Routes.channelMessage(config.channels.controlPanel, original.message_id)).catch((error) => {
      if (Number(error.code) !== 10008) throw error; return null;
    });
    if (!message) continue;
    const team = documents.teams.find((entry) => entry.id === original.team_id);
    const seasonTeam = documents.season_teams.find((entry) => entry.season_id === "s5" && entry.team_id === original.team_id);
    if (!team || !seasonTeam) continue;
    const review = { ...original };
    if (review.reviewed_by) {
      if (!reviewers.has(review.reviewed_by)) reviewers.set(review.reviewed_by, await rest.get(Routes.user(review.reviewed_by)));
      const user = reviewers.get(review.reviewed_by);
      review.reviewed_by_display ||= user.global_name || user.username;
      review.reviewed_at ||= /^(Approved|Denied) by /.test(message.embeds[0]?.footer?.text || "")
        ? message.embeds[0]?.timestamp : message.edited_timestamp;
    }
    const captainId = review.captain_id || /\*\*Captain:\*\* <@(\d+)>/.exec(message.embeds[0]?.description || "")?.[1]
      || documents.people.find((person) => person.id === seasonTeam.captain_person_id)?.discord_id;
    let iconUrl;
    if (team.icon_archive_message_id) {
      const archive = await rest.get(Routes.channelMessage(team.icon_archive_channel_id, team.icon_archive_message_id));
      iconUrl = (archive.attachments.find((entry) => entry.id === team.icon_archive_attachment_id) || archive.attachments[0])?.url;
    }
    if (!captainId) continue;
    const payload = nameReviewPayload({ review, team, seasonTeam, captainId, moderatorRoleId: config.roles.moderator, iconUrl });
    const { allowedMentions, ...body } = payload;
    body.allowed_mentions = { parse: [] };
    if (apply) fs.appendFileSync(backup, JSON.stringify({ message, proposed: body }) + "\n");
    if (apply) {
      await rest.patch(Routes.channelMessage(config.channels.controlPanel, message.id), { body });
      const check = await rest.get(Routes.channelMessage(config.channels.controlPanel, message.id));
      if ((check.embeds[0].color || 0) !== body.embeds[0].color || check.components[0].components.some((button) => Boolean(button.disabled) !== (review.status !== "pending"))) throw new Error(`Panel verification failed: ${message.id}`);
    }
    panels++;
  }
  const protectedIds = historicalEmojiIds(data);
  const activeIds = new Set(data.teams.filter((team) => team.status !== "former").map((team) => team.application_emoji_id));
  const retiredIds = new Set(data.teams.filter((team) => team.season_id === "s5" && team.status === "former")
    .flatMap((team) => [team.application_emoji_id, ...(team.retired_emoji_ids || [])]).filter(Boolean));
  const emojis = await rest.get(Routes.guildEmojis(config.discord.guildId));
  const unused = emojis.filter((emoji) => retiredIds.has(emoji.id) && !protectedIds.has(emoji.id) && !activeIds.has(emoji.id));
  if (apply) fs.appendFileSync(backup, JSON.stringify({ unusedEmojis: unused }) + "\n");
  // Preserve a copy of each image before removing unused Discord assets.
  for (const emoji of unused) {
    if (!apply) continue;
    const response = await fetch(`https://cdn.discordapp.com/emojis/${emoji.id}.${emoji.animated ? "gif" : "png"}`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Cannot back up emoji ${emoji.id}: HTTP ${response.status}`);
    if (apply) fs.writeFileSync(path.join(path.dirname(backup), `emoji-${emoji.id}.${emoji.animated ? "gif" : "png"}`), Buffer.from(await response.arrayBuffer()));
    await rest.delete(Routes.guildEmoji(config.discord.guildId, emoji.id), { reason: "Remove disbanded Season V team emoji with no completed-match references" });
  }
  console.log(JSON.stringify({ apply, panels, rolesReordered: order.length, unusedEmojis: unused.length,
    backup: apply ? backup : null }));
}
main().catch((error) => { console.error(adminError(error)); process.exitCode = 1; });
