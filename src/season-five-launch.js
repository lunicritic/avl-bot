const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { AVATAR_PATH, WEBHOOK_NAME } = require("./webhook-branding");

const LAUNCH_BUTTON = "s5app:launch";
const BANNER_CHANNELS = (process.env.S5_LAUNCH_BANNER_CHANNEL_IDS || "").split(",").map(v => v.trim()).filter(Boolean);
const ANNOUNCEMENT_CHANNEL = process.env.ANNOUNCEMENTS_CHANNEL_ID || null;
const ANNOUNCEMENT = process.env.S5_LAUNCH_ANNOUNCEMENT || "Season V registration is open. 4 Rounds of Swiss Qualifiers lead to a top-six double elimination playoff.";
function launchAllowed(interaction, councilRoleId) {
  const roles = interaction.member?.roles;
  return Boolean(councilRoleId && (Array.isArray(roles)
    ? roles.includes(councilRoleId) : roles?.cache?.has(councilRoleId)));
}

function launchPanel(state = {}) {
  const done = Boolean(state.completed_at);
  const running = state.status === "running";
  return {
    content: "## Season V launch\n" + (done ? "Season V launch completed."
      : running ? "Season V launch is in progress. Completed steps are saved."
      : state.last_error ? "Launch paused after an error. Council can retry to resume the remaining steps."
      : "Council: launch Season V registration, update server branding, publish banners and open team applications. This does not commence a match round."),
    components: [new ActionRowBuilder().addComponents(new ButtonBuilder()
      .setCustomId(LAUNCH_BUTTON).setLabel("Commence Season V").setStyle(ButtonStyle.Success)
      .setDisabled(done || running))], allowedMentions: { parse: [] }
  };
}

// Recover an accepted Discord send when the process died before its checkpoint.
// The boundary is persisted before the first send and all recovered messages
// must belong to this bot (or its webhook), with the exact step's payload.
async function findLaunchMessage(channel, since, predicate) {
  let before;
  while (true) {
    const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!page.size) return null;
    for (const message of page.values()) {
      if (message.createdTimestamp < since) return null;
      if (predicate(message)) return message;
    }
    before = page.last().id;
    if (page.size < 100) return null;
  }
}

function createSeasonFiveLaunch(options) {
  const { loadState, saveState, flushDataStore, fetchChannel, getWebhook,
    sendApplicationPanel, bannerPath, applicationChannelId } = options;
  const state = () => loadState().s5_launch || {};
  async function save(fields) {
    saveState({ ...loadState(), s5_launch: { ...state(), ...fields } });
    await flushDataStore();
  }
  async function step(key, action) {
    if (Object.hasOwn(state().steps || {}, key)) return state().steps[key];
    const value = await action();
    await save({ steps: { ...state().steps, [key]: value || true } });
    return value;
  }
  async function publish(channel, key, payload, webhook = null) {
    return step(key, async () => {
      const attachment = payload.files?.[0]?.name;
      const message = await findLaunchMessage(channel, Date.parse(state().requested_at), (candidate) =>
        (webhook ? candidate.webhookId === webhook.id : !candidate.webhookId && candidate.author?.id === channel.client.user.id) &&
        (attachment ? [...candidate.attachments.values()].some((file) => file.name === attachment)
          : candidate.content === payload.content))
        || await (webhook ? webhook.send({ ...payload, username: WEBHOOK_NAME, allowedMentions: { parse: [] } })
          : channel.send(payload));
      return message.id;
    });
  }
  async function banner(channel, key) {
    if (Object.hasOwn(state().steps || {}, key)) return;
    const webhook = await getWebhook(channel);
    await publish(channel, key, { files: [{ attachment: bannerPath, name: "AVL_S5_LAUNCH_BANNER.png" }] }, webhook);
  }
  async function run(guild, actorId) {
    if (state().completed_at) return;
    if (!ANNOUNCEMENT_CHANNEL || !applicationChannelId) throw Error("Configure the announcements and Season V applications channels before launching.");
    await save({ requested_at: state().requested_at || new Date().toISOString(),
      requested_by: state().requested_by || actorId, status: "running", last_error: null });
    try {
      await step("guild", async () => { await guild.edit({ name: "AVL Season V", icon: AVATAR_PATH }, "Council launched Season V"); });
      for (const [id, name] of [[process.env.S5_LAUNCH_SEASON_CATEGORY_ID, "AVL Season V"], [process.env.S5_LAUNCH_REGISTRATION_CATEGORY_ID, "Registration"]].filter(([id]) => id)) {
        await step(`rename:${id}`, async () => { await (await fetchChannel(id)).setName(name, "Council launched Season V"); });
      }
      for (const id of BANNER_CHANNELS) await banner(await fetchChannel(id), `banner:${id}`);
      await step("applications-enabled", async () => {
        saveState({ ...loadState(), application_enabled: true });
        await flushDataStore();
      });
      await step("application-panel", async () => {
        const channel = await fetchChannel(applicationChannelId);
        // Shared with /sendapp; publish checkpoints its individual sends too.
        await sendApplicationPanel(channel, publish);
      });
      await step("applications-visible", async () => {
        const channel = await fetchChannel(applicationChannelId);
        await channel.permissionOverwrites.edit(guild.id, { ViewChannel: null }, { reason: "Council launched Season V" });
      });
      const channel = await fetchChannel(ANNOUNCEMENT_CHANNEL);
      await banner(channel, "announcement-banner");
      if (!state().steps?.announcement) {
        await publish(channel, "announcement", { content: ANNOUNCEMENT }, await getWebhook(channel));
      }
      await save({ status: "completed", completed_at: new Date().toISOString(), last_error: null });
    } catch (error) {
      await save({ status: "failed", last_error: error.message });
      throw error;
    }
  }
  return { run };
}

module.exports = { createSeasonFiveLaunch, launchPanel, launchAllowed, findLaunchMessage,
  LAUNCH_BUTTON, BANNER_CHANNELS, ANNOUNCEMENT_CHANNEL, ANNOUNCEMENT };
