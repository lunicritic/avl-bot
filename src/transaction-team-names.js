const { escapeMarkdown } = require("discord.js");

function boldTeamName(name) {
  return `**${escapeMarkdown(String(name || "Unknown team"))}**`;
}

function transactionTeamReference(team, seasonId, { bold = true } = {}) {
  if (bold && seasonId === "s5" && team?.discord_role_id && team.status !== "former") {
    return `<@&${team.discord_role_id}>`;
  }
  return bold ? boldTeamName(team?.name) : team?.name ? escapeMarkdown(team.name) : null;
}

function rewriteTransactionEmbeds(embeds, roleNames = new Map(), { preserveRoleIds = new Set(), onlyRoleIds = null } = {}) {
  const unresolved = new Set();
  let replacements = 0;
  const rewritten = embeds.map((original) => {
    const embed = structuredClone(original);
    const names = new Map(roleNames);
    // Roles were reused between teams. The original embed author is the
    // historical team name, and takes precedence over today's role/database.
    if (embed.author?.name && !/^AVL\b/i.test(embed.author.name)) {
      for (const field of embed.fields || []) {
        if (field.name.trim().toLowerCase() === "team") {
          const match = /^<@&(\d+)>$/.exec(field.value.trim());
          if (match) names.set(match[1], embed.author.name);
        }
      }
    }
    const replace = (text, description = false) => typeof text === "string" ? text.replace(/<@&(\d+)>/g, (mention, id) => {
      if ((!description && preserveRoleIds.has(id) && names.get(id) === roleNames.get(id)) || (onlyRoleIds && !onlyRoleIds.has(id))) return mention;
      if (!names.get(id)) { unresolved.add(id); return mention; }
      replacements += 1;
      return description ? escapeMarkdown(names.get(id)) : boldTeamName(names.get(id));
    }) : text;
    for (const key of ["title", "description"]) if (embed[key]) embed[key] = replace(embed[key], key === "description");
    if (embed.author) embed.author.name = replace(embed.author.name);
    if (embed.footer) embed.footer.text = replace(embed.footer.text);
    for (const field of embed.fields || []) { field.name = replace(field.name); field.value = replace(field.value); }
    return embed;
  });
  return { embeds: rewritten, replacements, unresolved: [...unresolved] };
}

function historicalTransactionRoleNames(data, transaction, delivery) {
  const names = new Map();
  if (transaction.season_id !== "s5") return names;
  const sentAt = Date.parse(delivery.requested_at || transaction.created_at);
  for (const team of data.teams) {
    if (!team.discord_role_id) continue;
    const rename = data.transactions.filter((entry) => entry.season_id === "s5" && entry.team_id === team.id &&
      entry.type === "team_update" && entry.previous_name && entry.next_name && entry.previous_name !== entry.next_name &&
      Date.parse(entry.effective_at || entry.created_at) > sentAt)
      .sort((a, b) => Date.parse(a.effective_at || a.created_at) - Date.parse(b.effective_at || b.created_at))[0];
    const disbanded = team.status === "former" || data.seasonTeams.some((entry) =>
      entry.season_id === "s5" && entry.team_id === team.id && entry.status === "disbanded");
    if (rename || disbanded) names.set(rename?.previous_discord_role_id || team.discord_role_id, rename?.previous_name || team.name);
  }
  return names;
}

function writableEmbed(embed) {
  const pick = (object, keys) => Object.fromEntries(keys.filter((key) => object[key] !== undefined).map((key) => [key, object[key]]));
  const result = pick(embed, ["title", "description", "url", "timestamp", "color", "fields"]);
  for (const key of ["image", "thumbnail"]) if (embed[key]) result[key] = pick(embed[key], ["url"]);
  if (embed.author) result.author = pick(embed.author, ["name", "url", "icon_url"]);
  if (embed.footer) result.footer = pick(embed.footer, ["text", "icon_url"]);
  return result;
}

module.exports = { boldTeamName, transactionTeamReference, historicalTransactionRoleNames, rewriteTransactionEmbeds, writableEmbed };
