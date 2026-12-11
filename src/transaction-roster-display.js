function rewriteSeasonFiveRosterEmbeds(embeds) {
  let replacements = 0;
  const rewritten = structuredClone(embeds);
  for (const embed of rewritten) {
    for (const field of embed.fields || []) {
      if (String(field.name).trim().toLowerCase() !== "roster") continue;
      const match = /^(\d+)\/13$/.exec(String(field.value).trim());
      if (!match) continue;
      field.value = `${match[1]}/12`;
      replacements += 1;
    }
  }
  return { embeds: rewritten, replacements };
}

function isSeasonFiveTransactionMessage(message, { messageIds, spreadsheetId }) {
  return messageIds.has(message.id) || (message.embeds || []).some((embed) =>
    String(embed.description || "").includes(`/spreadsheets/d/${spreadsheetId}/`));
}

module.exports = { rewriteSeasonFiveRosterEmbeds, isSeasonFiveTransactionMessage };
