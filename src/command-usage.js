const { isPostgresBackendEnabled, query } = require("./database");
const { mutateState, flushDataStore } = require("./data");

function commandEvent(source, kind = "slash") {
  const options = source.options?.data || [];
  const path = [];
  let current = options;
  while (current.length) {
    const sub = current.find((item) => item.type === 1 || item.type === 2);
    if (!sub) break;
    path.push(sub.name);
    current = sub.options || [];
  }
  return {
    id: source.id,
    kind,
    command: [source.commandName || "ring check", ...path].join(" "),
    userId: source.user?.id || source.author?.id,
    guildId: source.guildId || null,
    channelId: source.channelId || null,
    sentAt: new Date(source.createdTimestamp).toISOString()
  };
}

async function recordCommandUsage(event, execute = query) {
  if (!event.id || !event.userId || !event.command) throw new Error("Incomplete command usage event.");
  if (execute !== query || isPostgresBackendEnabled()) {
    // The event and all counters commit together. Discord redelivery is a no-op.
    await execute(`
      WITH inserted AS (
        INSERT INTO league_command_usage
          (discord_event_id, kind, command_name, user_id, guild_id, channel_id, sent_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (discord_event_id) DO NOTHING RETURNING command_name, user_id
      )
      INSERT INTO league_command_counts (user_id, command_name, usage_count)
      SELECT scopes.user_id, scopes.command_name, 1 FROM inserted i
      CROSS JOIN LATERAL (VALUES ('', ''), ('', i.command_name),
        (i.user_id, ''), (i.user_id, i.command_name)) scopes(user_id, command_name)
      ON CONFLICT (user_id, command_name) DO UPDATE
        SET usage_count = league_command_counts.usage_count + 1
    `, [event.id, event.kind, event.command, event.userId, event.guildId, event.channelId, event.sentAt]);
    return;
  }
  mutateState((state) => {
    const usage = state.command_usage ||= { events: [], counts: {} };
    if (usage.events.some((item) => item.id === event.id)) return;
    usage.events.push(event);
    for (const key of ["total", `command:${event.command}`, `user:${event.userId}`, `user:${event.userId}:${event.command}`]) {
      usage.counts[key] = (usage.counts[key] || 0) + 1;
    }
  });
  await flushDataStore();
}

module.exports = { commandEvent, recordCommandUsage };
