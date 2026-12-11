const ROBLOX_USERNAME = /^[A-Za-z0-9_]{3,20}$/;
const PICKUPS_SETUP_COMMAND = "run cteam 1 9 && cteam 2 11 && setcolor 1 9 && setcolor 2 11 && setname 1 1 && setname 2 2 && footprints on && hitfeed";

function renderPickupsVoteSetup(queueNumber, sourceUrl, hostRoleId) {
  return `## Queue #${queueNumber} setup\n<@&${hostRoleId}> All players have joined the voice chat, meaning the server is ready to get started.\n\nOpen [Volleyball 4.2 > Servers](<https://example.invalid/asset/19>), send the link to your private server, and paste this command in the ingame F2 command panel:\n\`\`\`\n${PICKUPS_SETUP_COMMAND}\n\`\`\``;
}

function renderPickupsTeamCommand(queueNumber, teamingCommand, sourceUrl, hostRoleId = process.env.PICKUPS_HOST_ROLE_ID || null) {
  return `## Queue #${queueNumber} teams\n<@&${hostRoleId}> With teams decided, the match is now ready to commence.\n\nUse this teaming command in the F2 command panel to team players to their respective teams:\n\`\`\`\n${teamingCommand}\n\`\`\`\n-# All participants have been updated with their latest Bloxlink data. If you are not teamed, please notify the Host or reverify your Bloxlink if you are switching accounts.`;
}

async function refreshPickupsAccounts(teams, lookup, userInfo) {
  const accounts = {}, usernames = {};
  for (const id of [...new Set(teams.flat())]) {
    const robloxId = await lookup(id);
    if (!robloxId) throw new Error(`No current Bloxlink account for Discord user ${id}.`);
    const user = await userInfo(robloxId);
    if (!ROBLOX_USERNAME.test(user?.name || "")) throw new Error(`No current Roblox username for Discord user ${id}.`);
    usernames[id] = user.name;
    accounts[id] = { roblox_user_id: String(robloxId), roblox_username: user.name,
      roblox_display_name: user.displayName || null, roblox_synced_at: new Date().toISOString() };
  }
  return { usernames, accounts };
}

function isPickupsCaptainVote(message) {
  return (message?.embeds || []).some((embed) => embed.title === "__Vote For Captains__");
}

function candidateUsernameFromDiscordMember(member) {
  const nickname = member?.nickname || member?.nick || "";
  const nicknameUsername = /\(@([A-Za-z0-9_]{3,20})\)/.exec(nickname)?.[1];
  if (nicknameUsername) return nicknameUsername;
  const username = member?.user?.username || "";
  return ROBLOX_USERNAME.test(username) ? username : null;
}

function parsePickupsTeams(message) {
  const embed = (message?.embeds || []).find((item) =>
    /^⚔️ Queue#\d+$/u.test(item.title || "")
  );
  if (!embed) return null;

  const teams = [1, 2].map((number) => {
    const field = (embed.fields || []).find((item) =>
      new RegExp(`^__Team ${number}__`).test(item.name || "")
    );
    const ids = [...String(field?.value || "").matchAll(/<@(\d+)>/g)]
      .map((match) => match[1]);
    if (ids.length === 0 || new Set(ids).size !== ids.length) {
      throw new Error(`Queue post has no valid Team ${number} roster.`);
    }
    return ids;
  });

  if (new Set(teams.flat()).size !== teams.flat().length) {
    throw new Error("Queue post assigns a player to both teams.");
  }

  return { queueNumber: Number(embed.title.match(/Queue#(\d+)/)[1]), teams };
}

function buildPickupsTeamCommand(teams, usernamesByDiscordId) {
  const missing = [];
  const clauses = teams.flatMap((ids, index) => ids.map((id) => {
    const username = usernamesByDiscordId[id];
    if (!ROBLOX_USERNAME.test(username || "")) {
      missing.push(id);
      return null;
    }
    return `team ${username} ${index + 1}`;
  }));

  return {
    command: missing.length === 0 ? `run unff all && ${clauses.join(" && ")}` : null,
    missing
  };
}

module.exports = {
  refreshPickupsAccounts,
  PICKUPS_SETUP_COMMAND,
  renderPickupsVoteSetup,
  renderPickupsTeamCommand,
  isPickupsCaptainVote,
  parsePickupsTeams,
  buildPickupsTeamCommand,
  candidateUsernameFromDiscordMember
};
