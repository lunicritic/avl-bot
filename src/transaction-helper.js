const { createKeyedMutex } = require("./keyed-mutex");
const mutex = createKeyedMutex();
const TRANSACTION_HELP = "-# Added to a team you didn’t want to be part of? Use `/avlselfremove` in <#10000610051607994> to remove yourself from a team.\n-# Use `/avlblock` and `/avlunblock` to block or unblock teams from transacting you.";

// Reconcile from Discord, including a send accepted just before a process crash.
// A fixed content marker and webhook ownership prevent deleting anyone else's posts.
async function reconcileTransactionHelper({ channel, webhook, latestTransactionId, previousHelperId, enabled = true }) {
  return mutex.run(channel.id, async () => {
    const messages = [...(await channel.messages.fetch({ limit: 100 })).values()];
    const helpers = messages.filter((message) => message.webhookId === webhook.id && message.content === TRANSACTION_HELP);
    if (previousHelperId && !helpers.some((message) => message.id === previousHelperId)) {
      const previous = await channel.messages.fetch(previousHelperId).catch((error) => { if (Number(error.code) !== 10008) throw error; return null; });
      if (previous?.webhookId === webhook.id && previous.content === TRANSACTION_HELP) helpers.push(previous);
    }
    const newest = helpers.sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1)[0];
    const current = newest && BigInt(newest.id) > BigInt(latestTransactionId);
    for (const helper of helpers) {
      if (enabled && current && helper.id === newest.id) continue;
      await webhook.deleteMessage(helper.id).catch((error) => { if (Number(error.code) !== 10008) throw error; });
    }
    if (!enabled) return null;
    if (!current) return webhook.send({ content: TRANSACTION_HELP, allowedMentions: { parse: [] } });
    return newest;
  });
}

module.exports = { TRANSACTION_HELP, reconcileTransactionHelper };
