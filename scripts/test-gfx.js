const assert = require("assert/strict");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { getGfxContext, readGfxDocuments, resolvePlayer } = require("../src/gfx/context");
const { Downloader, readJson, writeJson } = require("../src/gfx/io");
const { AssetRegistry } = require("../src/gfx/assets");
const { AvatarService, avatarHash, cdnUrl } = require("../src/gfx/avatar");
const { validateScene, reviseSpec } = require("../src/gfx/spec");
const { Production } = require("../src/gfx/production");
const { createGfxTools, TOOL_CATALOG } = require("../src/gfx");

function fixture() {
  return {
    season: { id: "s4", league_name: "AVL", season_number: 4, private_token: "DO_NOT_EXPOSE" },
    people: [{ id: "pa", discord_id: "111", roblox_user_id: "123", roblox_username: "PlayerA" },
      { id: "pb", discord_id: "222", roblox_user_id: "456", roblox_username: "PlayerB" }],
    teams: [{ id: "a", name: "Alpha", hex_color: "#123456", icon_url: "https://cdn.discordapp.com/new.png" }, { id: "b", name: "Beta" }],
    season_teams: [{ team_id: "a", season_id: "s4", captain_person_id: "pa", initial_seed: 2 }],
    roster_memberships: [
      { person_id: "pa", team_id: "a", season_id: "s4", status: "inactive", joined_at: "2026-01-01", left_at: "2026-03-01", role: "captain", roster_slot: 1 },
      { person_id: "pa", team_id: "b", season_id: "s4", status: "active", joined_at: "2026-03-01", role: "player", roster_slot: 3 },
      { person_id: "pb", team_id: "a", season_id: "s3", status: "active", joined_at: "2025-01-01" }
    ],
    matches: [
      { id: "past", reference_id: "S4-Q-R1-M1", aliases: ["opening"], season_id: "s4", team_a_id: "a", team_b_id: "b", status: "completed", start_timestamp: Date.parse("2026-02-01") / 1000,
        team_branding: { team_a: { id: "a", name: "Old Alpha", icon_url: "https://cdn.discordapp.com/old.png" } } },
      { id: "next", season_id: "s4", team_a_id: "a", team_b_id: "b", status: "scheduled", stage_type: "playoffs", round_number: 1, series_type: "BO5" },
      { id: "bye", season_id: "s4", team_a_id: "a", team_b_id: null, is_bye: true, status: "completed", winner_team_id: "a" },
      { id: "old", season_id: "s3", team_a_id: "a", team_b_id: "b", status: "completed", start_timestamp: 1600000000 }
    ],
    results: [{ match_id: "past", winner_team_id: "a", team_a_sets: 2, team_b_sets: 0 }],
    state: { posts: [{ kind: "pickem_announcement", match_id: "past", pickem_gfx: { url: "https://cdn.discordapp.com/gfx.png" } }], secret: "DO_NOT_EXPOSE" }
  };
}

async function main() {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "avl-gfx-test-"));
  try {
    const data = fixture();
    const original = structuredClone(data);
    const historical = getGfxContext(data, "OPENING");
    assert.equal(historical.teams[0].name, "Old Alpha");
    assert.equal(historical.teams[0].roster[0].id, "pa");
    assert.equal(historical.teams[0].captain.id, "pa");
    assert.equal(historical.teams[1].roster.length, 0);
    const upcoming = getGfxContext(data, "next");
    assert.equal(upcoming.teams[1].roster[0].id, "pa");
    assert.equal(upcoming.match.series_type, "BO5");
    assert.equal(upcoming.standings.records[0].wins, 1);
    assert.equal(upcoming.standings.records[0].official_rank, null);
    assert.equal(getGfxContext(data, "old").season.season_number, undefined);
    assert.equal(JSON.stringify(historical).includes("DO_NOT_EXPOSE"), false);
    assert.deepEqual(data, original);
    assert.equal(resolvePlayer(data, "playera").id, "pa");
    assert.equal(resolvePlayer(data, "111").id, "pa");
    assert.throws(() => resolvePlayer({ people: [...data.people, { id: "duplicate", roblox_username: "PlayerA" }] }, "PlayerA"), /ambiguous/);
    data.results[0].winner_undecided = true;
    assert.equal(getGfxContext(data, "next").standings.records[0].wins, 0);
    let reads = 0;
    const loaded = await readGfxDocuments({ readDocuments: async (names) => { reads++; return new Map(names.map((name) => [name, data[name]])); } });
    assert.equal(reads, 1);
    assert.equal(loaded.season.id, "s4");
    await assert.rejects(readGfxDocuments({ readDocuments: async () => new Map() }), /Missing league document/);

    const registryPath = path.join(temporary, "assets.json");
    await writeJson(registryPath, { schema_version: 1, assets: [{ id: "missing-font", kind: "font", path: "missing.ttf" }] });
    const assets = new AssetRegistry({ root: temporary, registryPath });
    assert.equal((await assets.list())[0].availability, "missing");
    assert.equal((await assets.resolveMatch(data, historical)).teams[0].assets[0].url, "https://cdn.discordapp.com/old.png");
    const archiveCalls = [];
    const archiveIds = { channel_id: "10000853846249649", message_id: "10000362356407372", attachment_id: "10000794860233790" };
    const archivedFile = path.join(temporary, "archived-icon");
    await fs.writeFile(archivedFile, "PNG_FIXTURE");
    const archiveRegistry = new AssetRegistry({ root: temporary, registryPath, cacheDir: temporary, discordToken: "TEST_ONLY", downloader: {
      async cached(url, directory, options) {
        archiveCalls.push({ url, options });
        if (url.endsWith("expired.png")) { const error = new Error("expired"); error.status = 404; throw error; }
        return archivedFile;
      },
      async json(url, options) {
        archiveCalls.push({ url, options });
        return { attachments: [{ id: archiveIds.attachment_id, url: "https://cdn.discordapp.com/fresh.png?signature=FIXTURE" }] };
      }
    } });
    const refreshedIcon = await archiveRegistry.materialize({ id: "icon", kind: "logo", url: "https://cdn.discordapp.com/expired.png", archive: archiveIds });
    assert.equal(refreshedIcon.availability, "cached");
    assert.equal(archiveCalls[1].options.headers.Authorization, "Bot TEST_ONLY");
    assert.equal(archiveCalls[2].options, undefined, "Discord token must not accompany a CDN download");
    assert.equal(JSON.stringify(refreshedIcon).includes("TEST_ONLY"), false);
    assert.equal(archiveCalls[2].url.includes("signature=FIXTURE"), true, "Preserve the fresh signed attachment URL");

    const calls = [];
    let retries = 0;
    const downloader = new Downloader({ sleep: async () => {}, fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("redirect")) return new Response(null, { status: 302, headers: { location: "https://t0.rbxcdn.com/file" } });
      if (url.endsWith("retry") && retries++ < 2) return new Response(null, { status: 429 });
      return new Response("ok");
    } });
    assert.equal((await downloader.bytes("https://thumbnails.roblox.com/redirect", { headers: { "x-api-key": "TEST_ONLY" } })).toString(), "ok");
    assert.deepEqual(calls[1].options.headers, {});
    assert.equal((await downloader.bytes("https://avatar.roblox.com/retry")).toString(), "ok");
    assert.equal(retries, 3);
    await assert.rejects(downloader.bytes("https://localhost/file"), /Unsupported asset URL/);
    await assert.rejects(downloader.bytes("https://roblox.com.evil.test/file"), /Unsupported asset URL/);
    const limited = new Downloader({ maxBytes: 2, fetchImpl: async () => new Response("too long") });
    await assert.rejects(limited.bytes("https://t0.rbxcdn.com/file"), /size limit/);
    assert.match(cdnUrl("a".repeat(32)), /^https:\/\/t\d.rbxcdn.com\//);
    assert.match(cdnUrl(`30DAY-${"a".repeat(32)}`), /^https:\/\/t\d.rbxcdn.com\/30DAY-/);
    assert.throws(() => cdnUrl("https://example.org/a"), /Invalid Roblox CDN/);

    let version = 1;
    let imports = 0;
    const avatarCalls = [];
    const fakeDownload = {
      sleep: async () => {},
      async json(url, options) {
        avatarCalls.push({ url, options });
        if (url.includes("/avatar-3d")) return { state: "Completed", imageUrl: "https://t0.rbxcdn.com/manifest" };
        if (url.endsWith("/manifest")) return { obj: "https://t0.rbxcdn.com/obj", mtl: "https://t0.rbxcdn.com/mtl", textures: ["a".repeat(32)] };
        return { playerAvatarType: "R6", assets: [{ id: 1, currentVersionId: version }], bodyColors: {}, scales: {} };
      },
      async bytes(url) { return Buffer.from(url.endsWith("/mtl") ? `newmtl skin\nmap_Kd ${"a".repeat(32)}\n` : "o Head\n"); }
    };
    const fakeBlender = async (request) => {
      imports++;
      await fs.writeFile(request.output, "BLENDER_FIXTURE");
      return { blend_path: request.output, controls: ["head"], fidelity: "test_fixture" };
    };
    const avatarService = new AvatarService({ downloader: fakeDownload, cacheDir: temporary, blender: fakeBlender, apiKey: "TEST_ONLY" });
    const first = await avatarService.prepare(data.people[0]);
    assert.equal(first.status, "ready");
    assert.equal((await avatarService.prepare(data.people[0])).cached, true);
    assert.equal(imports, 1);
    version++;
    const changed = await avatarService.prepare(data.people[0]);
    assert.notEqual(first.avatar_hash, changed.avatar_hash);
    assert.equal(imports, 2);
    const refreshed = await avatarService.prepare(data.people[0], { refresh: true });
    assert.notEqual(changed.manifest_path, refreshed.manifest_path);
    assert.equal((await avatarService.prepare(data.people[0])).manifest_path, refreshed.manifest_path);
    await fs.access(changed.blend_path);
    assert.equal(imports, 3);
    assert.equal(avatarCalls.find((call) => call.url.includes("avatar-3d")).options.headers["x-api-key"], "TEST_ONLY");
    assert.equal(JSON.stringify(changed).includes("TEST_ONLY"), false);
    assert.equal(avatarHash({ assets: [{ id: 2 }, { id: 1 }] }), avatarHash({ assets: [{ id: 1 }, { id: 2 }] }));
    const noAuth = new AvatarService({ downloader: fakeDownload, cacheDir: path.join(temporary, "no-auth"), apiKey: "" });
    const blocked = await noAuth.prepare(data.people[0]);
    assert.equal(blocked.status, "fallback_required");
    assert.equal(blocked.code, "ROBLOX_AUTH_REQUIRED");
    const denied = new AvatarService({ cacheDir: temporary, apiKey: "TEST_ONLY", downloader: {
      json: async () => { const error = new Error("denied"); error.status = 403; throw error; }
    } });
    await assert.rejects(denied.download3d("123", temporary), /thumbnail:read/);
    let polls = 0;
    const pending = new AvatarService({ cacheDir: temporary, apiKey: "TEST_ONLY", downloader: {
      sleep: async () => {}, json: async () => { polls++; return { state: "Pending" }; }
    } });
    await assert.rejects(pending.download3d("123", temporary), /still pending/);
    assert.equal(polls, 5, "Pending 3D thumbnails must stop after bounded retries");
    await assert.rejects(avatarService.prepare(data.people[0], { source: { path: first.blend_path, avatar_hash: "old" } }), /does not match/);

    const spec = { schema_version: 1, id: "test-scene", subjects: [{ id: "a", manifest_path: first.manifest_path, transform: { scale: 1.1 } }] };
    const valid = validateScene(spec);
    assert.equal(valid.camera.preset, "low");
    assert.throws(() => validateScene({ ...spec, id: "../escape" }), /Invalid id/);
    assert.throws(() => validateScene({ ...spec, camera: { typo: "low" } }), /Unknown camera/);
    assert.throws(() => validateScene({ ...spec, render: { width: 100000 } }), /width/);
    assert.throws(() => validateScene({ ...spec, subjects: [...spec.subjects, ...spec.subjects] }), /Duplicate subject/);
    const revision = { scene_id: spec.id, expected_revision: 1, subjects: [{ id: "a", transform: { position: [-1, 0, 0] } }] };
    assert.equal(reviseSpec(valid, revision).subjects[0].transform.scale, 1.1);
    assert.throws(() => reviseSpec(valid, { ...revision, subjects: [{ id: "unknown" }] }), /Unknown subject/);

    let failBuild = false;
    const production = new Production({ workDir: temporary, blender: async (request) => {
      if (failBuild) throw new Error("deliberate failed import");
      await fs.writeFile(request.output, "BLENDER_FIXTURE");
      return request.operation === "render" ? { image_path: request.output } : { blend_path: request.output };
    } });
    const scene = await production.build(spec);
    assert.equal(scene.revision, 1);
    await assert.rejects(production.build(spec), /already exists/);
    failBuild = true;
    await assert.rejects(production.revise(revision), /deliberate/);
    assert.equal((await production.getScene(spec.id)).revision, 1, "Failed rebuild must retain previous scene");
    failBuild = false;
    const revised = await production.revise(revision);
    assert.equal(revised.revision, 2);
    await assert.rejects(production.revise(revision), /Stale revision/);
    const preview = await production.render(spec.id);
    assert.equal(preview.revision, 2);
    assert.notEqual(preview.image_path, (await production.render(spec.id)).image_path);
    const pointer = await readJson(path.join(temporary, "scenes", spec.id, "scene.json"));
    assert.equal(pointer.blend_path, revised.blend_path);

    const tools = createGfxTools({ workDir: temporary, registryPath, read: async () => { reads++; return fixture(); }, blender: fakeBlender });
    assert.equal(Object.keys(tools).length, TOOL_CATALOG.length);
    const beforeReads = reads;
    await tools.get_gfx_context({ match_id: "next" });
    await tools.get_gfx_context({ match_id: "past" });
    assert.equal(reads, beforeReads + 2, "Each tool call must get fresh league data");
    await assert.rejects(tools.get_gfx_context({ match_id: "next", extra: true }), /Unknown argument/);
    console.log("GFX context, registry, auth isolation, avatar cache, validation and revision tests passed.");
  } finally {
    // mkdtemp owns this exact directory, never a user-supplied target.
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
