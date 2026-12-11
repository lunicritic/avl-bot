const { escapeMarkdown } = require("discord.js");
const { qualifierTransactionLockSchedule } = require("./transaction-lock-jobs");

function transactionWindowExpiry(data, state, teamIds, now = Date.now()) {
  const candidates = qualifierTransactionLockSchedule(data)
    .filter((job) => job.payload.team_ids.some((id) => teamIds.includes(id)))
    .map((job) => job.dueAt.getTime());
  if (state.transactions_close_at) candidates.push(Date.parse(state.transactions_close_at));
  const next = candidates.filter((time) => Number.isFinite(time) && time > now).sort((a, b) => a - b)[0];
  return next ? new Date(next).toISOString() : null;
}

function transactionPromptPayload(data, transaction, options = {}) {
  const team = data.teams.find((entry) => entry.id === (transaction.to_team_id || transaction.team_id));
  const from = data.teams.find((entry) => entry.id === transaction.from_team_id);
  const target = transaction.target_user_id || data.people.find((entry) => entry.id === transaction.person_id)?.discord_id;
  const name = escapeMarkdown(team?.name || "the team");
  const requester = `<@${transaction.requested_by_user_id}>`;
  let title, description;
  if (transaction.type === "transfer") {
    title = "Snake?";
    description = `${requester} wants to add you to their team.\nLeave ${escapeMarkdown(from?.name || "your current team")} and join ${name}?`;
  } else if (transaction.type === "captain_transfer") {
    title = "Accept Captaincy?";
    description = `${requester} wants to transfer captaincy to you.\nBecome Captain of ${name}?\nThe current Captain will become ${transaction.make_previous_captain_vice ? "Vice Captain" : "a Player"}.`;
  } else {
    title = "Join Team?";
    description = `${requester} wants to add you to their team.\nJoin ${name}?`;
  }
  const expires = Date.parse(transaction.expires_at);
  description += transaction.expires_on_transaction_close
    ? `\n\n-# This prompt expires when transactions close${Number.isFinite(expires) ? ` <t:${Math.floor(expires / 1000)}:R>` : " (time not yet scheduled)"}.`
    : `\n\n-# This prompt expires${Number.isFinite(expires) ? ` <t:${Math.floor(expires / 1000)}:R>` : " when transactions close"}.`;
  const icon = Object.hasOwn(options, 'iconUrl') ? options.iconUrl : team?.icon_url;
  const colour = String(team?.hex_color || "#FBB304").replace(/^#/, "");
  return { content: `<@${target}>`, embeds: [{ author: { name: team?.name || "AVL", ...(icon ? { icon_url: icon } : {}) },
    title, description, color: /^[\da-f]{6}$/i.test(colour) ? parseInt(colour, 16) : 0xfbb304,
    ...(icon ? { thumbnail: { url: icon } } : {}) }] };
}

module.exports = { transactionPromptPayload, transactionWindowExpiry };
