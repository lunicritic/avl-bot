const { PermissionFlagsBits } = require("discord.js");

function callerCanAccess(interaction, channel, write = false) {
  if (!channel || !interaction.guildId || channel.guildId !== interaction.guildId ||
      !interaction.user?.id) return false;
  const permissions = channel.permissionsFor(interaction.user.id);
  const required = [PermissionFlagsBits.ViewChannel,
    write ? PermissionFlagsBits.SendMessages : PermissionFlagsBits.ReadMessageHistory];
  return permissions?.has(required) === true;
}

module.exports = { callerCanAccess };
