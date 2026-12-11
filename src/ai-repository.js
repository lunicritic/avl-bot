const { redact } = require('./sensitive-text');
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { renderPickupsVoteSetup, renderPickupsTeamCommand } = require("./pickups-team-command");

// This is an explicit source-only boundary. No filesystem path supplied by the
// model is opened; all reads use this startup snapshot's allowlisted map.
function sourcePath(name) {
  if (typeof name !== "string" || name.includes("\\") || name.split("/").some(p => !p || p.startsWith("."))) return false;
  return ["index.js", "package.json", "README.md"].includes(name) ||
    /^(src|scripts)\/[\w/-]+\.(js|py)$/.test(name) || /^docs\/[\w/-]+\.md$/.test(name) ||
    /^gfx\/[\w/-]+\.(json|py|md)$/.test(name) || /^src\/gfx\/[\w/-]+\.(json|md)$/.test(name) ||
    /^assets\/(?:season-v\/application-messages|format-review-overrides)\.json$/.test(name);
}

async function createRepository({ root = path.join(__dirname, ".."), env = process.env } = {}) {
  const files = new Map();
  async function collect(relative) {
    const location = path.join(root, relative);
    let stat;
    try { stat = await fs.lstat(location); } catch (error) { if (error.code === "ENOENT") return; throw error; }
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const entry of (await fs.readdir(location)).sort()) {
        if (!entry.startsWith(".")) await collect(relative ? `${relative}/${entry}` : entry);
      }
    } else if (stat.isFile() && sourcePath(relative) && stat.size <= 4_000_000) {
      files.set(relative, redact(await fs.readFile(location, "utf8"), env));
    }
  }
  for (const entry of ["src", "scripts", "docs", "gfx", "assets/season-v/application-messages.json", "assets/format-review-overrides.json", "index.js", "package.json", "README.md"]) await collect(entry);
  const hash = createHash("sha256");
  for (const [name, text] of files) hash.update(name).update("\0").update(text).update("\0");
  const sha = /^[a-f0-9]{40}$/i.test(env.RAILWAY_GIT_COMMIT_SHA || "") ? env.RAILWAY_GIT_COMMIT_SHA : null;
  const metadata = { source: "deployed runtime source", commit: sha, snapshot: hash.digest("hex"), files: files.size };
  const repository = env.AVL_AI_GITHUB_REPOSITORY || '';
  const link = (name, line) => sha && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ? `https://github.com/${repository}/blob/${sha}/${name}#L${line}` : null;
  function execute(name, args) {
    if (!args || typeof args !== "object" || Array.isArray(args)) throw Error("invalid_tool_arguments");
    if (name === "repo_list") {
      if (typeof args.filter !== "string" || args.filter.length > 200) throw Error("invalid_tool_arguments");
      const found = [...files.keys()].filter(p => p.toLowerCase().includes(args.filter.toLowerCase()));
      return { ...metadata, paths: found.slice(0, 300), truncated: found.length > 300 };
    }
    if (name === "repo_read") {
      if (!files.has(args.path) || !Number.isInteger(args.start) || args.start < 1 || !Number.isInteger(args.count) || args.count < 1 || args.count > 160) throw Error("invalid_source_range");
      const lines = files.get(args.path).split(/\r?\n/);
      const content = lines.slice(args.start - 1, args.start - 1 + args.count).map((text, i) => `${args.start + i}: ${text}`).join("\n");
      return { ...metadata, path: args.path, totalLines: lines.length, url: link(args.path, args.start), content: content.slice(0, 24000), truncated: content.length > 24000 };
    }
    if (name === "repo_search") {
      if (typeof args.query !== "string" || !args.query.trim() || args.query.length > 200 || typeof args.path !== "string" || args.path.length > 240 || !Number.isInteger(args.offset) || args.offset < 0 || args.offset > 10000) throw Error("invalid_search");
      const matches = [];
      for (const [file, text] of files) {
        if (args.path && file !== args.path && !file.startsWith(args.path.replace(/\/$/, "") + "/")) continue;
        text.split(/\r?\n/).forEach((line, index) => {
          if (line.toLowerCase().includes(args.query.toLowerCase())) matches.push({ path: file, line: index + 1, text: line.slice(0, 500), url: link(file, index + 1) });
        });
      }
      return { ...metadata, matches: matches.slice(args.offset, args.offset + 25), total: matches.length, nextOffset: args.offset + 25 < matches.length ? args.offset + 25 : null };
    }
    if (name === "pickups_preview") {
      const url = "https://discord.com/channels/EXAMPLE/CHANNEL/MESSAGE";
      if (args.kind === "vote_setup") return { fictional: true, path: "src/pickups-team-command.js", text: renderPickupsVoteSetup(123, url, "EXAMPLE_HOST_ROLE") };
      if (args.kind === "teams") return { fictional: true, path: "src/pickups-team-command.js", text: renderPickupsTeamCommand(123, "run unff all && team ExamplePlayer1 1 && team ExamplePlayer2 2", url) };
      throw Error("invalid_preview_kind");
    }
    throw Error("unsupported_tool");
  }
  return { metadata, execute };
}
module.exports = { createRepository, sourcePath, redact };
