const { escapeMarkdown } = require("discord.js");

function nameReviewPayload({ review, team, seasonTeam, captainId, moderatorRoleId, iconUrl, notify = false }) {
  const complete = review.status !== "pending";
  const approved = review.status === "validate";
  const colour = String(team.hex_color || team.brick_hex || "#FBB304").replace(/^#/, "");
  const embed = {
    title: "Season V team name review",
    description: [`**Team:** ${escapeMarkdown(review.name)}`, `**Captain:** <@${captainId}>`,
      `**Slot:** ${seasonTeam.slot_number}`, review.previous_name ? `**Previous name:** ${escapeMarkdown(review.previous_name)}` : "New team application."].join("\n"),
    color: /^[\da-f]{6}$/i.test(colour) ? parseInt(colour, 16) : 0xfbb304,
    ...(iconUrl ? { thumbnail: { url: iconUrl } } : {})
  };
  if (complete) {
    embed.footer = { text: review.reviewed_by ? `${approved ? "Approved" : "Denied"} by ${review.reviewed_by_display || review.reviewed_by}` : "Review closed — team disbanded or name changed" };
    const timestamp = review.reviewed_at || review.closed_at;
    if (timestamp) embed.timestamp = timestamp;
  }
  return {
    content: [process.env.S5_NAME_REVIEW_USER_ID ? `<@${process.env.S5_NAME_REVIEW_USER_ID}>` : "", moderatorRoleId ? `<@&${moderatorRoleId}>` : ""].filter(Boolean).join(" "),
    embeds: [embed],
    components: [{ type: 1, components: [
      { type: 2, custom_id: `s5app:validate:${review.id}`, label: "Validate", style: 3, disabled: complete },
      { type: 2, custom_id: `s5app:deny:${review.id}`, label: "Deny", style: 4, disabled: complete }
    ] }],
    allowedMentions: { parse: [], users: notify && process.env.S5_NAME_REVIEW_USER_ID ? [process.env.S5_NAME_REVIEW_USER_ID] : [], roles: notify && moderatorRoleId ? [moderatorRoleId] : [] }
  };
}

module.exports = { nameReviewPayload };
