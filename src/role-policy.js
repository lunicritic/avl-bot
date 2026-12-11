const { PermissionFlagsBits } = require("discord.js");

function findRoleIdCollisions(entries) {
  const namesById = new Map();

  for (const [name, roleId] of entries) {
    if (!roleId) {
      continue;
    }

    const names = namesById.get(roleId) || [];
    names.push(name);
    namesById.set(roleId, names);
  }

  return [...namesById.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([roleId, names]) => ({ roleId, names }));
}

function isEveryoneRole(guild, roleId, role = null) {
  const everyoneRoleIds = new Set(
    [guild?.id, guild?.roles?.everyone?.id]
      .filter(Boolean)
      .map(String)
  );

  return Boolean(
    roleId &&
    (
      everyoneRoleIds.has(String(roleId)) ||
      (role?.id && everyoneRoleIds.has(String(role.id)))
    )
  );
}

async function configuredRoleError(guild, roleId, options = {}) {
  if (!guild) {
    return "No Discord guild is available.";
  }

  if (!roleId) {
    return "No Discord role is configured.";
  }

  if (isEveryoneRole(guild, roleId)) {
    return "The @everyone role cannot be used for this configuration.";
  }

  const role = options.role || await guild.roles.fetch(roleId).catch(() => null);

  if (!role) {
    return `Discord role ${roleId} was not found.`;
  }

  if (isEveryoneRole(guild, roleId, role)) {
    return "The @everyone role cannot be used for this configuration.";
  }

  if (role.managed && options.allowManaged !== true) {
    return `${role.name || roleId} is managed by Discord or an integration and cannot be modified by the bot.`;
  }

  return null;
}

function targetMemberMutationError(guild, me, targetMember) {
  if (!targetMember) {
    return null;
  }

  if (!targetMember.id) {
    return "The target Discord member is invalid.";
  }

  if (
    targetMember.guild?.id &&
    String(targetMember.guild.id) !== String(guild.id)
  ) {
    return "The target member does not belong to this Discord guild.";
  }

  if (String(targetMember.id || "") === String(guild.ownerId || "")) {
    return "The server owner's roles cannot be modified by the bot.";
  }

  if (targetMember.manageable === true) {
    return null;
  }

  if (targetMember.manageable === false) {
    return "The bot's highest role is not above the target member's highest role.";
  }

  const botHighestRole = me?.roles?.highest;
  const targetHighestRole = targetMember.roles?.highest;

  if (
    botHighestRole &&
    targetHighestRole &&
    typeof botHighestRole.comparePositionTo === "function" &&
    botHighestRole.comparePositionTo(targetHighestRole) <= 0
  ) {
    return "The bot's highest role is not above the target member's highest role.";
  }

  if (
    botHighestRole &&
    targetHighestRole &&
    typeof botHighestRole.comparePositionTo === "function"
  ) {
    return null;
  }

  return "The target member's Discord role hierarchy could not be verified.";
}

async function roleMutationError(guild, roleId, targetMember = null) {
  if (!guild) {
    return "No Discord guild is available.";
  }

  if (!roleId) {
    return "No Discord role is configured.";
  }

  if (isEveryoneRole(guild, roleId)) {
    return "The @everyone role cannot be used for this configuration.";
  }

  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);

  if (!me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return "The bot is missing Manage Roles.";
  }

  const role = await guild.roles.fetch(roleId).catch(() => null);

  if (!role) {
    return `Discord role ${roleId} was not found.`;
  }

  const configurationError = await configuredRoleError(guild, roleId, { role });

  if (configurationError) {
    return configurationError;
  }

  if (role.permissions?.any([
    PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.KickMembers, PermissionFlagsBits.ModerateMembers
  ])) {
    return "A league roster role cannot carry server administration or moderation permissions.";
  }

  if (!role.editable) {
    return `The bot's highest role is not above ${role.name}.`;
  }

  return targetMemberMutationError(guild, me, targetMember);
}

module.exports = {
  configuredRoleError,
  findRoleIdCollisions,
  roleMutationError,
  targetMemberMutationError
};
