require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const { REST, Routes } = require("discord.js");
const config = require("../src/config");
const { COUNTRY_FLAG_OPTIONS } = require("../src/country-flag-options");
const { FLAG_DIRECTORY, flagFileForRole } = require("../src/country-flags");
const { countryRoleOrderPlan } = require('../src/country-role-order');

async function main() {
  const apply = process.argv.includes("--apply");
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const route = `/guilds/${config.discord.guildId}/onboarding`;
  const onboarding = await rest.get(route);
  const roles = await rest.get(Routes.guildRoles(config.discord.guildId));
  const prompt = onboarding.prompts.find((entry) => /country flag/i.test(entry.title));
  if (!prompt) throw new Error("The existing country-flag onboarding question was not found.");
  if (prompt.options.some((option) => !COUNTRY_FLAG_OPTIONS.some((entry) => entry.emoji === option.emoji?.name))) {
    throw new Error("Onboarding contains additional countries; preserve them in the catalog before applying.");
  }
  for (const option of COUNTRY_FLAG_OPTIONS) {
    const asset = flagFileForRole(option.emoji);
    if (!asset || !fs.existsSync(path.join(FLAG_DIRECTORY, asset))) throw new Error(`Missing flag image for ${option.title}.`);
  }
  const missing = COUNTRY_FLAG_OPTIONS.filter((entry) => !roles.some((role) => role.name === entry.emoji));
  console.log(JSON.stringify({ apply, total: COUNTRY_FLAG_OPTIONS.length, create: missing.map((entry) => entry.title) }));
  if (!apply) return;
  const backup = path.join(config.rootDir, "backups", `flags-${Date.now()}.json`);
  fs.mkdirSync(path.dirname(backup), { recursive: true });
  fs.writeFileSync(backup, JSON.stringify({ roles, onboarding }, null, 2));
  const template = roles.find((role) => role.name === "🇦🇺");
  if (!template || template.managed || template.permissions !== "0") throw new Error("Unexpected existing flag role permissions.");
  const oldFlagIds = new Set(prompt.options.flatMap((option) => option.role_ids));
  const highestFlag = Math.max(...roles.filter((role) => oldFlagIds.has(role.id)).map((role) => role.position));
  const boundary = roles.filter((role) => !oldFlagIds.has(role.id) && role.position > highestFlag).sort((a, b) => a.position - b.position)[0];
  if (!boundary) throw new Error("Could not identify the role above the country-flag group.");
  for (const option of missing) {
    roles.push(await rest.post(Routes.guildRoles(config.discord.guildId), { reason: "Expand AVL country flags for onboarding and spreadsheet profiles", body: {
      name: option.emoji, permissions: "0", color: template.color, hoist: template.hoist, mentionable: template.mentionable
    } }));
    console.log(`Created ${option.title}`);
  }
  const flagRoles = COUNTRY_FLAG_OPTIONS.map((option) => roles.find((role) => role.name === option.emoji));
  const fresh = await rest.get(Routes.guildRoles(config.discord.guildId));
  const flagIds = new Set(flagRoles.map((role) => role.id));
  const { positions } = countryRoleOrderPlan(fresh);
  await rest.patch(Routes.guildRoles(config.discord.guildId), { body: positions, reason: "Order flags OCE, AS, NA, EU, SA, International" });
  const options = COUNTRY_FLAG_OPTIONS.map((option, index) => {
    const existing = prompt.options.find((entry) => entry.emoji?.name === option.emoji);
    return { ...(existing ? { id: existing.id } : {}), title: option.title, description: existing?.description || "",
      emoji_name: option.emoji, emoji_id: null, emoji_animated: false, role_ids: [flagRoles[index].id], channel_ids: existing?.channel_ids || [] };
  });
  const prompts = onboarding.prompts.map((entry) => ({ ...entry, options: entry.id === prompt.id ? options : entry.options.map(({ emoji, ...option }) => ({
    ...option, emoji_id: emoji?.id || null, emoji_name: emoji?.name || null, emoji_animated: emoji?.animated || false
  })) }));
  await rest.put(route, { body: { prompts }, reason: "Add 50 ordered country choices with matching roles" });
  const verified = await rest.get(route);
  const actual = verified.prompts.find((entry) => entry.id === prompt.id).options;
  if (actual.length !== options.length || actual.some((entry, index) => entry.title !== options[index].title || entry.role_ids[0] !== options[index].role_ids[0])) {
    throw new Error("Country onboarding verification failed.");
  }
  const ordered = (await rest.get(Routes.guildRoles(config.discord.guildId))).filter((role) => flagIds.has(role.id)).sort((a, b) => b.position - a.position);
  if (ordered.some((role, index) => role.id !== flagRoles[index].id || (index > 0 && ordered[index - 1].position - role.position !== 1))) throw new Error("Flag role ordering verification failed.");
  console.log(`Verified ${actual.length} onboarding choices and matching role order. Backup: ${backup}`);
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
