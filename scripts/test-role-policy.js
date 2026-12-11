const assert = require("assert");

const {
  configuredRoleError,
  findRoleIdCollisions,
  roleMutationError,
  targetMemberMutationError
} = require("../src/role-policy");

function guildFixture(options = {}) {
  const hasManageRoles = options.hasManageRoles !== false;
  const role = options.role === undefined
    ? { id: "role-1", name: "Team Role", editable: true }
    : options.role;
  const me = options.me === undefined
    ? {
        id: "bot-1",
        permissions: {
          has: () => hasManageRoles
        },
        roles: {
          highest: {
            comparePositionTo: () => options.botRoleComparison ?? 1
          }
        }
      }
    : options.me;

  return {
    id: "guild-1",
    ownerId: "owner-1",
    members: {
      me,
      fetchMe: async () => options.fetchedMe === undefined ? me : options.fetchedMe
    },
    roles: {
      everyone: { id: "guild-1" },
      fetch: async () => role
    }
  };
}

{
  const collisions = findRoleIdCollisions([
    ["roles.council", "100"],
    ["roles.referee", "200"],
    ["roles.media", null],
    ["teamSlots.1", "100"],
    ["teamSlots.2", "300"],
    ["roles.captain", "200"]
  ]);

  assert.deepStrictEqual(collisions, [
    {
      roleId: "100",
      names: ["roles.council", "teamSlots.1"]
    },
    {
      roleId: "200",
      names: ["roles.referee", "roles.captain"]
    }
  ]);
  assert.deepStrictEqual(findRoleIdCollisions([]), []);
  assert.deepStrictEqual(findRoleIdCollisions([["optional", null], ["empty", ""]]), []);
}

(async () => {
  assert.strictEqual(
    await configuredRoleError(guildFixture(), "guild-1"),
    "The @everyone role cannot be used for this configuration."
  );
  assert.strictEqual(
    await configuredRoleError(
      guildFixture({
        role: { id: "managed-role", name: "Integration Role", managed: true }
      }),
      "managed-role"
    ),
    "Integration Role is managed by Discord or an integration and cannot be modified by the bot."
  );
  assert.strictEqual(
    await configuredRoleError(
      guildFixture({
        role: { id: "managed-role", name: "Integration Role", managed: true }
      }),
      "managed-role",
      { allowManaged: true }
    ),
    null
  );
  const { PermissionsBitField } = require("discord.js");
  const elevated = { id: "staff", name: "Staff", editable: true,
    permissions: new PermissionsBitField(["ManageRoles"]) };
  assert.match(await roleMutationError(guildFixture({ role: elevated }), elevated.id), /administration/);
  assert.strictEqual(
    await roleMutationError(null, "role-1"),
    "No Discord guild is available."
  );
  assert.strictEqual(
    await roleMutationError(guildFixture(), null),
    "No Discord role is configured."
  );
  assert.strictEqual(
    await roleMutationError(guildFixture({ hasManageRoles: false }), "role-1"),
    "The bot is missing Manage Roles."
  );
  assert.strictEqual(
    await roleMutationError(guildFixture({ me: null, fetchedMe: null }), "role-1"),
    "The bot is missing Manage Roles."
  );
  assert.strictEqual(
    await roleMutationError(guildFixture({ role: null }), "missing-role"),
    "Discord role missing-role was not found."
  );
  assert.strictEqual(
    await roleMutationError(guildFixture(), "guild-1"),
    "The @everyone role cannot be used for this configuration."
  );
  assert.strictEqual(
    await roleMutationError(
      guildFixture({
        role: {
          id: "managed-role",
          name: "Managed Role",
          managed: true,
          editable: true
        }
      }),
      "managed-role"
    ),
    "Managed Role is managed by Discord or an integration and cannot be modified by the bot."
  );
  assert.strictEqual(
    await roleMutationError(
      guildFixture({ role: { id: "role-1", name: "Managed Role", editable: false } }),
      "role-1"
    ),
    "The bot's highest role is not above Managed Role."
  );
  assert.strictEqual(
    await roleMutationError(guildFixture(), "role-1"),
    null
  );

  const guild = guildFixture();
  const manageableTarget = {
    id: "member-1",
    guild: { id: guild.id },
    manageable: true
  };

  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, null),
    null
  );
  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, {}),
    "The target Discord member is invalid."
  );
  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, {
      id: "member-1",
      guild: { id: "another-guild" },
      manageable: true
    }),
    "The target member does not belong to this Discord guild."
  );
  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, {
      id: guild.ownerId,
      guild: { id: guild.id },
      manageable: false
    }),
    "The server owner's roles cannot be modified by the bot."
  );
  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, {
      id: "member-2",
      guild: { id: guild.id },
      manageable: false
    }),
    "The bot's highest role is not above the target member's highest role."
  );
  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, manageableTarget),
    null
  );
  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, {
      id: "member-3",
      roles: { highest: { id: "target-highest" } }
    }),
    null
  );
  const equalHierarchyGuild = guildFixture({ botRoleComparison: 0 });
  assert.strictEqual(
    targetMemberMutationError(
      equalHierarchyGuild,
      equalHierarchyGuild.members.me,
      {
        id: "member-4",
        roles: { highest: { id: "target-highest" } }
      }
    ),
    "The bot's highest role is not above the target member's highest role."
  );
  assert.strictEqual(
    targetMemberMutationError(guild, guild.members.me, {
      id: "member-5"
    }),
    "The target member's Discord role hierarchy could not be verified."
  );
  assert.strictEqual(
    await roleMutationError(guild, "role-1", manageableTarget),
    null
  );
  assert.strictEqual(
    await roleMutationError(guild, "role-1", {
      id: "member-6",
      guild: { id: guild.id },
      manageable: false
    }),
    "The bot's highest role is not above the target member's highest role."
  );

  console.log("Role policy tests passed.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
