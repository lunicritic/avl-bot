const { PermissionFlagsBits: P } = require("discord.js");

// A future Discord permission must be considered explicitly before a reaction can grant it.
const ordinaryChannelPermissions = [
  P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AddReactions, P.Stream, P.Connect, P.Speak,
  P.UseVAD, P.EmbedLinks, P.AttachFiles, P.UseExternalEmojis, P.UseExternalStickers, P.UseApplicationCommands,
  P.RequestToSpeak, P.CreatePublicThreads, P.CreatePrivateThreads, P.SendMessagesInThreads,
  P.UseEmbeddedActivities, P.UseSoundboard, P.UseExternalSounds, P.SendVoiceMessages,
  P.SendPolls, P.UseExternalApps, P.SendTTSMessages
].reduce((bits, permission) => bits | permission, 0n);
const ordinaryGuildPermissions = ordinaryChannelPermissions | P.ChangeNickname;

function bits(field) {
  return typeof field?.bitfield === "bigint" && field.bitfield >= 0n ? field.bitfield : null;
}

// Pass a freshly fetched guild channel collection. Guild channels expose their own
// overwrites even when permissions are synchronized to a category. Threads inherit from their parent.
function maySelfAssignRole({ guildId, role, channels, mode, protectedRoleIds, protectedChannelIds }) {
  if (!guildId || !role?.id || role.guild?.id !== guildId || role.id === guildId ||
      role.managed || !role.editable || !["divider", "reaction"].includes(mode) ||
      !protectedRoleIds || !protectedChannelIds || protectedRoleIds.has(role.id) || !channels?.size) return false;
  const granted = bits(role.permissions);
  const baseline = bits(role.guild.roles?.everyone?.permissions);
  if (granted === null || baseline === null || (granted & ~ordinaryGuildPermissions) !== 0n ||
      (mode === "divider" && granted !== 0n)) return false;
  for (const channel of channels.values()) {
    if (channel?.isThread?.()) continue;
    const overwrites = channel?.permissionOverwrites?.cache;
    if (channel?.guildId !== guildId || !overwrites) return false;
    const overwrite = overwrites.get(role.id);
    const allow = overwrite ? bits(overwrite.allow) : 0n;
    const deny = overwrite ? bits(overwrite.deny) : 0n;
    if (allow === null || deny === null || (allow & ~ordinaryChannelPermissions) !== 0n ||
        (mode === "divider" && allow !== 0n)) return false;
    if (!protectedChannelIds.has(channel.id) && !protectedChannelIds.has(channel.parentId)) continue;
    // Adding a role can open a private room. Removing a role with a deny overwrite can open it too.
    if (allow !== 0n || deny !== 0n) return false;
    const everyone = overwrites.get(guildId);
    const everyoneAllow = everyone ? bits(everyone.allow) : 0n;
    const everyoneDeny = everyone ? bits(everyone.deny) : 0n;
    if (everyoneAllow === null || everyoneDeny === null ||
        (granted & ordinaryChannelPermissions & ~baseline & ~everyoneAllow & ~everyoneDeny) !== 0n) return false;
  }
  return true;
}

function protectedSelfServiceChannelIds(config, aiChannelId, applicationChannelIds = []) {
  return new Set([
    aiChannelId, config.channels.staffChat, config.channels.controlPanel, config.channels.resultBuilderAssets,
    config.channels.captainApplications, config.channels.season5Applications, config.applications.categoryId,
    config.resultBuilderSimulation.officialsChannelId, config.resultBuilderSimulation.matchLinksChannelId,
    ...config.resultBuilder.slots.flatMap(slot => [
      config.channels[slot.officialsChannelKind], config.channels[slot.matchLinksChannelKind]
    ]),
    ...applicationChannelIds
  ].filter(Boolean));
}

module.exports = { maySelfAssignRole, protectedSelfServiceChannelIds };
