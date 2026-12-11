const assert = require("assert/strict");
const sharp = require("sharp");
const { Client, MessagePayload } = require("discord.js");
const { PANEL_CONTENT, WELCOME_CONTENT, applicationMembership, applicationMessage, colourPixel } = require("../src/season-five-application-messages");
const { reconcileTeamBranding, teamEmojiName } = require("../src/season-five-branding");

async function main() {
  assert(PANEL_CONTENT.startsWith("# Season V Team Applications\nApply your team here for AVL Season V!"));
  assert(PANEL_CONTENT.endsWith("-# \u200e \u200e"));
  assert(PANEL_CONTENT.includes("   -# - If team name is validated, will be eligible for Season V team"));
  assert(WELCOME_CONTENT.includes("right away — get at least 6 or more players"));
  assert(PANEL_CONTENT.length <= 2000 && WELCOME_CONTENT.length <= 2000);
  assert(!PANEL_CONTENT.includes("When both requirements"));
  assert(WELCOME_CONTENT.endsWith("-# \u200e \u200e"));
  const pixel = await colourPixel("#12AB34");
  const metadata = await sharp(pixel).metadata();
  assert.equal(metadata.width, 100); assert.equal(metadata.height, 100);
  assert.deepEqual([...await sharp(pixel).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer()], [18, 171, 52]);
  await assert.rejects(() => colourPixel("red"));
  const app = { owner_id: "123", name: "Bluejay", brick_color: 1004, brick_name: "Really red", brick_hex: "#FF0000", hex_color: "#FF0060", icon_url: "https://example.com/icon.png" };
  const themedPrompt = await applicationMessage({ ...app, step: 1 });
  assert(JSON.stringify(themedPrompt.components).includes("Season V Theme: **Universities**"));
  for (let step = 1; step <= 5; step += 1) {
    const payload = await applicationMessage({ ...app, step }, { theme: "Books", iconUrl: "https://example.com/fresh.png" });
    assert.equal(payload.flags, 32768);
    assert.equal(payload.content, undefined); assert.equal(payload.embeds, undefined);
    const json = JSON.stringify(payload.components);
    assert(!json.includes("{{")); assert(!json.includes("Athens")); assert(!json.includes("Example United"));
    const container = payload.components.find((entry) => entry.type === 17);
    assert.equal(container.accent_color, 0x5DABFF);
    assert.equal(container.components[0].accessory.media.url, "attachment://avl-s5.png");
    if (step === 5) assert.equal(container.components[2].accessory.media.url, "attachment://team-colour.png");
    else assert(!payload.files.some((file) => file.name === "team-colour.png"), "prompts must not show recorded colours");
    if (step === 5) {
      assert.equal(container.components.find((entry) => entry.type === 12).items[0].media.url, "https://example.com/fresh.png");
      assert(json.includes("Bluejay")); assert(json.includes("#FF0060"));
    }
    // Exercise discord.js serialization of raw Components V2 and attachments.
    const message = new MessagePayload({ client: new Client({ intents: [] }) }, payload);
    message.resolveBody(); await message.resolveFiles();
    assert.equal(message.body.flags, 32768);
    for (const file of message.files || []) assert(Buffer.isBuffer(file.data));
    if (step <= 4) {
      const recorded = await applicationMessage(app, { recordedStep: step });
      assert(JSON.stringify(recorded.components).includes("Recorded!"));
      assert(!JSON.stringify(recorded.components).includes("-# AVL Season V Team Applications"));
      assert.equal(recorded.components[0].accent_color, 4849587);
      if ([2, 3].includes(step)) assert.equal(recorded.files.length, 1);
    }
  }
  assert(JSON.stringify((await applicationMessage(app, { recordedStep: 3, skipped: true })).components).includes("HEX Colour Skipped!"));
  assert.equal((await applicationMessage(app, { recordedStep: 3, skipped: true })).components[0].accent_color, 4849587);
  const malicious = await applicationMessage({ ...app, name: "{{hex}}", step: 5 });
  assert(JSON.stringify(malicious.components).includes("Team Name: **{{hex}}**"));

  // Exercise the production send/record routing without sending Discord messages.
  const fs = require("fs"), vm = require("vm"), acorn = require("acorn");
  const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
  const functions = acorn.parse(source, { ecmaVersion: "latest" }).body.filter((node) => node.type === "FunctionDeclaration");
  const names = new Set(["getS5Webhook", "sendS5ApplicationWebhook", "sendS5ApplicationStep", "recordS5ApplicationStep"]);
  let hooksCreated = 0, botSends = 0;
  const webhookPayloads = [], hooks = [];
  const hook = { name: "AVL Season V", owner: { id: "bot" }, send: async (payload) => { webhookPayloads.push(payload); return { id: "hook-message" }; } };
  const channel = { id: "ticket", client: { user: { id: "bot" } },
    fetchWebhooks: async () => hooks,
    createWebhook: async ({ name, avatar }) => { assert.equal(name, "AVL Season V"); assert(avatar); hooksCreated++; hooks.push(hook); return hook; },
    send: async () => { botSends++; return { id: "bot-message" }; },
    messages: { fetch: async () => { throw new Error("Recorded messages must not edit the prompt"); } }
  };
  const context = vm.createContext({ WEBHOOK_NAME: "AVL Season V", AVATAR_PATH: "s5.png",
    s5ApplicationPayload: applicationMessage, updateS5Application: () => {}, flushDataStore: async () => {} });
  vm.runInContext(functions.filter((node) => names.has(node.id.name)).map((node) => source.slice(node.start, node.end)).join("\n"), context);
  await context.sendS5ApplicationStep(channel, { ...app, step: 1 });
  for (let step = 2; step <= 5; step++) await context.sendS5ApplicationStep(channel, { ...app, step });
  for (let step = 1; step <= 4; step++) await context.recordS5ApplicationStep(channel,
    { step, prompt_step: step, prompt_message_id: "previous" }, app);
  assert.equal(hooksCreated, 1, "reuse the bot-owned webhook within a ticket");
  assert.equal(botSends, 4, "all later prompts use the bot identity");
  assert.equal(webhookPayloads.length, 5, "first prompt and all Recorded messages use the season webhook");
  assert(webhookPayloads.every((payload) => payload.username === "AVL Season V" && payload.withComponents));

  const data = { season: { id: "s5" }, people: [{ id: "p", discord_id: "123" }], seasonTeams: [], rosterMemberships: [] };
  const seasonTeam = { season_id: "s5", team_id: "t", status: "active", captain_person_id: "p" };
  data.seasonTeams.push(seasonTeam);
  assert.equal(applicationMembership(data, "123"), seasonTeam, "captain blocked even without a roster row");
  seasonTeam.captain_person_id = "someone-else";
  assert.equal(applicationMembership(data, "123"), undefined);
  data.rosterMemberships.push({ season_id: "s5", team_id: "t", person_id: "p", status: "active" });
  assert.equal(applicationMembership(data, "123"), seasonTeam);
  data.rosterMemberships[0].status = "inactive";
  assert.equal(applicationMembership(data, "123"), undefined);
  seasonTeam.season_id = "s4"; seasonTeam.captain_person_id = "p";
  assert.equal(applicationMembership(data, "123"), undefined, "old-season captain can apply");
  seasonTeam.season_id = "s5"; seasonTeam.status = "disbanded";
  assert.equal(applicationMembership(data, "123"), undefined);

  assert.equal(teamEmojiName("Example United!"), "exampleunited");
  let creates = 0, icons = 0, failCreate = false;
  const emojis = new Map();
  const role = { icon: null, setIcon: async (buffer) => { assert(buffer.length < 256 * 1024); icons += 1; role.icon = "hash"; } };
  const team = { id: "t", name: "Bluejay", discord_role_id: "role", icon_archive_attachment_id: "icon1" };
  const guild = { features: [], roles: { fetch: async () => role }, emojis: {
    fetch: async () => emojis,
    create: async ({ name, attachment }) => {
      if (failCreate) throw new Error("Emoji slots full");
      assert(Buffer.isBuffer(attachment)); creates += 1;
      const emoji = { id: String(creates), name }; emojis.set(emoji.id, emoji); return emoji;
    }
  } };
  const options = { team, guild, resolveIcon: async () => "url", fetchBuffer: async () => pixel, save: async (fields) => Object.assign(team, fields) };
  assert.deepEqual(await reconcileTeamBranding(options), []);
  assert.equal(creates, 1); assert.equal(icons, 0); assert.equal(team.emoji, "<:bluejay:1>");
  await reconcileTeamBranding(options); assert.equal(creates, 1, "retry must not duplicate emoji");
  guild.features.push("ROLE_ICONS");
  await reconcileTeamBranding(options); assert.equal(icons, 1, "boost unlock applies role icon");
  await reconcileTeamBranding(options); assert.equal(icons, 1);
  role.icon = null; await reconcileTeamBranding(options); assert.equal(icons, 2, "restore removed role icon");
  team.icon_archive_attachment_id = "icon2"; failCreate = true;
  assert.equal((await reconcileTeamBranding(options)).length, 1);
  assert.equal(icons, 3, "emoji capacity failure must not prevent role icon");
  failCreate = false; await reconcileTeamBranding(options);
  assert.equal(creates, 2); assert.equal(emojis.size, 2, "retain old emoji for historical references");
  console.log("Season V application formatting, membership gate, and branding tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
