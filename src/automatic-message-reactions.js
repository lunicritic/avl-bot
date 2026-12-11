const DEFAULT_AUTOMATIC_REACTION_EMOJIS = Object.freeze(["⭐", "❌"]);

async function addAutomaticMessageReactions(
  message,
  channelIds,
  emojis = DEFAULT_AUTOMATIC_REACTION_EMOJIS
) {
  const configuredChannelIds = new Set(
    (channelIds || []).map((channelId) => String(channelId))
  );

  if (!configuredChannelIds.has(String(message?.channelId || ""))) {
    return false;
  }

  const results = await Promise.allSettled(
    emojis.map((emoji) => message.react(emoji))
  );
  const failures = results
    .map((result, index) => ({ result, emoji: emojis[index] }))
    .filter(({ result }) => result.status === "rejected")
    .map(({ result, emoji }) => new Error(
      `Could not add the ${emoji} automatic reaction.`,
      { cause: result.reason }
    ));

  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `Failed to add ${failures.length} automatic message reaction(s).`
    );
  }

  return true;
}

module.exports = {
  DEFAULT_AUTOMATIC_REACTION_EMOJIS,
  addAutomaticMessageReactions
};
