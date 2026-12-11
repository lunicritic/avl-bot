require("dotenv").config({ quiet: true });
const fs = require("fs/promises");
const readline = require("readline");
const { createGfxTools, TOOL_CATALOG } = require("../src/gfx");

async function main() {
  const [command = "tools", inputFile] = process.argv.slice(2);
  const tools = createGfxTools();
  async function invoke(name, args, id) {
    try {
      if (!Object.hasOwn(tools, name)) throw new Error(`Unknown GFX tool ${name}; run 'npm run gfx -- tools'.`);
      return { ...(id != null ? { id } : {}), ok: true, result: await tools[name](args || {}) };
    } catch (error) {
      return { ...(id != null ? { id } : {}), ok: false, error: { code: error.code || "GFX_ERROR", message: error.message } };
    }
  }
  if (command === "tools") return console.log(JSON.stringify(TOOL_CATALOG, null, 2));
  if (command === "serve") {
    const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      let response;
      try { const request = JSON.parse(line); response = await invoke(request.tool, request.arguments, request.id); }
      catch { response = { ok: false, error: { code: "INVALID_JSON", message: "Expected one JSON request per line." } }; }
      console.log(JSON.stringify(response));
    }
    return;
  }
  let json = "{}";
  if (inputFile === "-") {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    json = Buffer.concat(chunks).toString("utf8");
  } else if (inputFile) json = await fs.readFile(inputFile, "utf8");
  const response = await invoke(command, JSON.parse(json.replace(/^\uFEFF/, "")));
  console.log(JSON.stringify(response, null, 2));
  if (!response.ok) process.exitCode = 1;
}

main().catch((error) => {
  console.log(JSON.stringify({ ok: false, error: { code: "GFX_ERROR", message: error.message } }));
  process.exitCode = 1;
}).finally(async () => { await require("../src/database").closePool(); });
