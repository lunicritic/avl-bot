const { logger: console, safeErrorMessage } = require('./safe-logger');
const { callerCanAccess } = require("./channel-permissions");
const { randomInt, createHash } = require("node:crypto");
const { ButtonStyle, ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require("discord.js");
const { createKeyedMutex } = require("./keyed-mutex");

const JOIN_PREFIX = "avl_giveaway:";
const PARTICIPANTS_PREFIX = JOIN_PREFIX + "participants:";
const PAGE_SIZE = 10;
const { pickups } = require("./config");
const TIME_UNITS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const PRIVATE = MessageFlags.Ephemeral;

function parseDuration(input) {
  const value = String(input).trim().toLowerCase();
  if (value === "tomorrow") return TIME_UNITS.d;
  const normalized = value.replace(/\b(seconds?|minutes?|hours?|days?|weeks?)\b/g, word => word[0]).replace(/\s+/g, "");
  if (!/^(?:\d+[smhdw])+$/.test(normalized)) return null;
  const ms = [...normalized.matchAll(/(\d+)([smhdw])/g)].reduce((total, [, count, unit]) => total + Number(count) * TIME_UNITS[unit], 0);
  return ms >= TIME_UNITS.m && ms <= 30 * TIME_UNITS.d ? ms : null;
}

function drawWinners(entries, count, excluded = [], random = randomInt) {
  const available = [...new Set(entries)].filter(id => !excluded.includes(id));
  const drawn = [];
  while (available.length && drawn.length < count) {
    const i = random(available.length);
    drawn.push(available[i]);
    available[i] = available.at(-1);
    available.pop();
  }
  return drawn;
}

function giveawayCommand() {
  const count = (option, required) => option.setName("winners").setDescription("Number of winners").setMinValue(1).setMaxValue(20).setRequired(required);
  const message = option => option.setName("message").setDescription("Giveaway message ID or link").setRequired(true);
  return new SlashCommandBuilder().setName("giveaway").setDescription("Host and manage AVL giveaways")
    .addSubcommand(cmd => cmd.setName("create").setDescription("Start a giveaway with button entry")
      .addStringOption(option => option.setName("duration").setDescription("For example 1h 30m, 1 week, or tomorrow").setRequired(true))
      .addIntegerOption(option => count(option, true))
      .addStringOption(option => option.setName("prize").setDescription("Prize or giveaway title").setMaxLength(200).setRequired(true))
      .addChannelOption(option => option.setName("channel").setDescription("Where to post it").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand(cmd => cmd.setName("end").setDescription("End a giveaway now and draw winners").addStringOption(message))
    .addSubcommand(cmd => cmd.setName("reroll").setDescription("Draw new winners from the remaining entrants")
      .addStringOption(message).addIntegerOption(option => count(option, false)))
    .addSubcommand(cmd => cmd.setName("cancel").setDescription("Cancel a giveaway without drawing winners").addStringOption(message))
    .addSubcommand(cmd => cmd.setName("participants").setDescription("View the entrant list").addStringOption(message))
    .addSubcommand(cmd => cmd.setName("list").setDescription("List active giveaways"));
}

function giveawayMessage(record) {
  const open = record.status === "open";
  const closing = open ? `<t:${Math.floor(record.ends_at / 1000)}:F> (<t:${Math.floor(record.ends_at / 1000)}:R>)` :
    record.status === "cancelled" ? "Cancelled" : "Ended";
  return {
    embeds: [{
      title: record.prize, description: open ? "Use the button to enter or withdraw." : undefined,
      color: 0x5976CE, fields: [
        { name: open ? "Drawing" : "Status", value: closing },
        { name: "Host", value: `<@${record.host_id}>`, inline: true },
        { name: "Winners", value: String(record.winner_count), inline: true },
        { name: "Entries", value: String(record.entries.length), inline: true }
      ]
    }],
    components: open ? [{ type: 1, components: [
      { type: 2, style: ButtonStyle.Primary, label: "Enter / Withdraw", custom_id: JOIN_PREFIX + record.id, emoji: { name: "🎉" } }
    ] }] : [],
    allowedMentions: { parse: [] }
  };
}

function isGiveawayHost(interaction) {
  const roles = interaction.member?.roles;
  return Boolean(roles?.cache?.has(pickups.hostRoleId) || Array.isArray(roles) && roles.includes(pickups.hostRoleId));
}

function managesGiveaway(interaction, record) {
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
    (isGiveawayHost(interaction) && record.host_id === interaction.user.id);
}

function participantPage(record, requestedPage) {
  const pages = Math.max(1, Math.ceil(record.entries.length / PAGE_SIZE));
  const index = Math.max(0, Math.min(pages - 1, requestedPage || 0));
  const entrants = record.entries.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE);
  const button = (label, page, disabled = false) => ({
    type: 2, style: ButtonStyle.Secondary, label, disabled,
    custom_id: PARTICIPANTS_PREFIX + record.id + ":" + label + ":" + page
  });
  return {
    embeds: [{
      title: record.prize, color: 0x5976CE,
      description: entrants.length ? entrants.map(id => "<@" + id + ">").join("\n") : "No entries yet.",
      footer: { text: "Page " + (index + 1) + " of " + pages + " · " + record.entries.length + " entries" }
    }],
    components: pages > 1 ? [{ type: 1, components: [
      button("First", 0, index === 0), button("Back", index - 1, index === 0),
      button("Forward", index + 1, index === pages - 1), button("Last", pages - 1, index === pages - 1)
    ] }] : [],
    allowedMentions: { parse: [] }
  };
}

function createGiveaways({ guildId, read, write, now = Date.now }) {
  const mutex = createKeyedMutex();
  const persist = record => write(record.id, record);
  const link = record => `https://discord.com/channels/${guildId}/${record.channel_id}/${record.message_id}`;

  async function publish(guild, record) {
    const channel = await guild.channels.fetch(record.channel_id);
    if (!channel?.isTextBased() || !channel.messages) throw new Error("The giveaway channel is unavailable.");
    if (!record.message_id) {
      const recent = await channel.messages.fetch({ limit: 50 });
      const recovered = recent.find(message => message.author.id === guild.client.user.id &&
        message.components.some(row => row.components.some(button => button.customId === JOIN_PREFIX + record.id)));
      const msg = recovered || await channel.send({ ...giveawayMessage(record), nonce: record.id, enforceNonce: true });
      record = { ...record, message_id: msg.id };
      await persist(record);
    }
    if (record.needs_render) {
      await channel.messages.edit(record.message_id, giveawayMessage(record)).catch(error => {
        if (Number(error.code) !== 10008 || record.status === "open") throw error;
      });
      record = { ...record, needs_render: false };
      await persist(record);
    }
    if (!record.pending_result) return record;
    const { winners, key } = record.pending_result;
    const content = winners.length ?
      `Congratulations! ${winners.map(id => `<@${id}>`).join(", ")} won **${record.prize}**.\n${link(record)}` :
      `No eligible entries for **${record.prize}**.\n${link(record)}`;
    const recent = await channel.messages.fetch({ limit: 50 });
    const alreadyPosted = recent.some(message => message.author.id === guild.client.user.id && message.content === content);
    if (!alreadyPosted) await channel.send({ content, nonce: key, enforceNonce: true, allowedMentions: { parse: [], users: winners } });
    record = { ...record, pending_result: null };
    await persist(record);
    return record;
  }

  async function eligible(guild, record) {
    const members = await guild.members.fetch();
    return record.entries.filter(id => members.has(id) && !members.get(id).user.bot);
  }

  async function end(guild, record) {
    const winners = drawWinners(await eligible(guild, record), record.winner_count);
    const next = { ...record, status: "ended", all_winners: winners, needs_render: true,
      pending_result: { winners, key: record.id + "-end" } };
    await persist(next);
    return publish(guild, next);
  }

  async function handleCommand(interaction) {
    if (interaction.guildId !== guildId) return;
    const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!canManage && !isGiveawayHost(interaction)) {
      return interaction.reply({ content: "Only AVL Hosts and server managers can manage giveaways.", flags: PRIVATE });
    }
    await interaction.deferReply({ flags: PRIVATE });
    const { guild, options } = interaction;
    const action = options.getSubcommand();
    try {
      if (action === "list") {
        const records = Object.values(read()).filter(record => record.status === "open" &&
          callerCanAccess(interaction, guild.channels.cache.get(record.channel_id)));
        return interaction.editReply({ content: records.slice(0, 10).map(record =>
          record.message_id ? `[${record.prize}](${link(record)})` : record.prize).join("\n").slice(0, 1950) || "No active giveaways.", allowedMentions: { parse: [] } });
      }
      if (action === "create") {
        const ms = parseDuration(options.getString("duration", true));
        if (!ms) throw new Error("Enter a duration from 1 minute to 30 days, such as `1h 30m`.");
        const channel = options.getChannel("channel") || interaction.channel;
        if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel?.type)) throw new Error("Choose a server text channel.");
        if (!callerCanAccess(interaction, channel, true)) throw new Error("Choose a channel where you can read and post.");
        const required = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory];
        if (!channel.permissionsFor(guild.members.me)?.has(required)) throw new Error("AVL needs permission to send embeds and read messages in that channel.");
        const record = { id: interaction.id, channel_id: channel.id, host_id: interaction.user.id, prize: options.getString("prize", true),
          winner_count: options.getInteger("winners", true), ends_at: now() + ms, status: "open", entries: [] };
        await mutex.run(record.id, async () => {
          await persist(record);
          const posted = await publish(guild, record);
          await interaction.editReply(`Giveaway posted: ${link(posted)}`);
        });
        return;
      }
      const id = options.getString("message", true).trim().match(/(?:^|\/)(\d{17,20})\/?$/)?.[1];
      const record = Object.values(read()).find(entry => entry.message_id === id && id);
      if (!record || !managesGiveaway(interaction, record) ||
          !callerCanAccess(interaction, guild.channels.cache.get(record.channel_id), action !== "participants")) throw new Error("Choose a giveaway you manage.");
      if (action === "participants") return interaction.editReply(participantPage(record, 0));
      await mutex.run(record.id, async () => {
        let current = read()[record.id];
        if (current.pending_result) current = await publish(guild, current);
        if (action === "reroll") {
          if (current.status !== "ended") throw new Error("End the giveaway before rerolling.");
          const winners = drawWinners(await eligible(guild, current), options.getInteger("winners") || 1, current.all_winners);
          if (!winners.length) throw new Error("There are no remaining eligible entrants.");
          current = { ...current, all_winners: [...current.all_winners, ...winners],
            pending_result: { winners, key: createHash("sha256").update(interaction.id).digest("hex").slice(0, 24) } };
          await persist(current);
          await publish(guild, current);
        } else {
          if (current.status !== "open") throw new Error("This giveaway is already closed.");
          if (action === "end") await end(guild, current);
          else {
            current = { ...current, status: "cancelled", needs_render: true };
            await persist(current);
            await publish(guild, current);
          }
        }
        await interaction.editReply("Giveaway updated.");
      });
    } catch (error) {
      await interaction.editReply(`Giveaway: ${error.message}`);
    }
  }

  async function handleButton(interaction) {
    if (interaction.guildId !== guildId || interaction.user.bot) return;
    if (interaction.customId.startsWith(PARTICIPANTS_PREFIX)) {
      const [id, , page] = interaction.customId.slice(PARTICIPANTS_PREFIX.length).split(":");
      const record = read()[id];
      if (!record || !managesGiveaway(interaction, record) ||
          !callerCanAccess(interaction, interaction.guild.channels.cache.get(record.channel_id))) {
        return interaction.reply({ content: "This giveaway list is restricted to its host and server managers.", flags: PRIVATE });
      }
      return interaction.update(participantPage(record, Number.parseInt(page, 10)));
    }
    await interaction.deferReply({ flags: PRIVATE });
    const id = interaction.customId.slice(JOIN_PREFIX.length);
    await mutex.run(id, async () => {
      const record = read()[id];
      if (!record || record.channel_id !== interaction.channelId ||
          record.message_id && record.message_id !== interaction.message.id || record.status !== "open" || record.ends_at <= now()) {
        return interaction.editReply("This giveaway is closed.");
      }
      const user = interaction.user.id;
      const joined = !record.entries.includes(user);
      await persist({ ...record, message_id: interaction.message.id,
        entries: joined ? [...record.entries, user] : record.entries.filter(id => id !== user), needs_render: true });
      await interaction.editReply(joined ? "You entered the giveaway." : "You withdrew your entry.");
    });
  }

  async function reconcile(guild) {
    if (guild?.id !== guildId) return;
    for (const record of Object.values(read())) {
      await mutex.run(record.id, async () => {
        const current = read()[record.id];
        if (current.status === "open" && current.ends_at <= now() && current.message_id) await end(guild, current);
        else if (!current.message_id || current.needs_render || current.pending_result) await publish(guild, current);
      }).catch(error => console.warn(`Giveaway ${record.id} will retry: ${safeErrorMessage(error)}`));
    }
  }

  return { handleCommand, handleButton, reconcile };
}

module.exports = { createGiveaways, giveawayCommand, parseDuration, drawWinners, JOIN_PREFIX };
