const assert = require("assert/strict");
const fs = require("fs");
const { Routes } = require("discord.js");
const { WEBHOOK_NAME, AVATAR_PATH, seasonFiveWebhookPayload, syncSeasonFiveWebhooks } = require("../src/webhook-branding");

async function main() {
  const payload = { content: "Keep the content", username: "AVL Season IV", avatarURL: "https://old.example/avatar.png", files: [], allowedMentions: { parse: [] } };
  assert.deepEqual(seasonFiveWebhookPayload(payload), {
    content: payload.content, username: WEBHOOK_NAME, files: payload.files, allowedMentions: payload.allowedMentions
  });
  assert.equal(payload.username, "AVL Season IV", "normalization must not mutate queued payloads");
  const hooks = [
    { id: "old", name: "AVL Season IV" },
    { id: "current", name: "AVL Season V" },
    { id: "branded", name: "AVL Season V", avatar: "existing-s5-avatar" },
    { id: "unrelated", name: "Other league" },
    { id: "historical", name: "AVL Season III" }
  ];
  const patches = [];
  const rest = {
    get: async (route) => { assert.equal(route, Routes.guildWebhooks("guild")); return hooks; },
    patch: async (route, options) => {
      patches.push({ route, options });
      Object.assign(hooks.find((hook) => Routes.webhook(hook.id) === route), { name: options.body.name, avatar: "uploaded" });
    }
  };
  assert.equal((await syncSeasonFiveWebhooks({ rest, guildId: "guild" })).length, 2);
  assert.equal(patches.length, 0, "preview must not edit webhooks");
  await syncSeasonFiveWebhooks({ rest, guildId: "guild", apply: true });
  assert.deepEqual(patches.map((entry) => entry.route), [Routes.webhook("old"), Routes.webhook("current")]);
  for (const entry of patches) {
    assert.equal(entry.options.body.name, WEBHOOK_NAME);
    assert.deepEqual(Buffer.from(entry.options.body.avatar.split(",")[1], "base64"), fs.readFileSync(AVATAR_PATH));
  }
  await syncSeasonFiveWebhooks({ rest, guildId: "guild", apply: true });
  assert.equal(patches.length, 2, "restarts must not re-upload already branded avatars");
  await assert.rejects(syncSeasonFiveWebhooks({ rest, apply: true }), /Missing DISCORD_GUILD_ID/);
  hooks[0].name = "AVL Season IV";
  await assert.rejects(syncSeasonFiveWebhooks({
    rest: { ...rest, patch: async () => { throw new Error("Denied"); } }, guildId: "guild", apply: true
  }), /Denied/, "background worker must see failures so they can be retried");
  const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
  const acorn = require("acorn");
  const declarations = acorn.parse(source, { ecmaVersion: "latest" }).body.filter((node) => node.type === "FunctionDeclaration");
  const body = (name) => { const node = declarations.find((entry) => entry.id.name === name); return source.slice(node.start, node.end); };
  assert(!body("start").includes("await syncSeasonFiveWebhooks"), "avatar rate limits must never block command readiness");
  assert(body("startBackgroundWorkers").includes("await syncSeasonFiveWebhooks"));
  console.log("Season V webhook branding tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
