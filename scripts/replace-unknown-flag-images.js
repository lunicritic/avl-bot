const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/replace-unknown-flag-images.js [--apply] (configured spreadsheets and local Unknown Flag PNG)"); process.exit(0); }
require("dotenv").config({ quiet: true, ...(process.env.AVL_ENV_FILE ? { path: process.env.AVL_ENV_FILE } : {}) });
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { google } = require("googleapis");
const { REST, Routes } = require("discord.js");
const config = require("../src/config");

const { imageCells } = require("../src/sheet-image-cells");

function isUnknownFlagUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && /\/Unknown[ _-]*Flag(?:[-_][\da-f]+)?\.png$/i.test(decodeURIComponent(url.pathname));
  } catch { return false; }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const settings = config.googleSheets;
  const sheets = google.sheets({ version: "v4", auth: new google.auth.JWT({
    email: settings.clientEmail, key: settings.privateKey.replace(/\\n/g, "\n"), scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  }) });
  const read = async (spreadsheetId) => {
    // A values read with FORMULA rendering also returns literal strings. Read the
    // cell type to ensure a repair never promotes a user-entered name to a formula.
    const { data } = await sheets.spreadsheets.get({ spreadsheetId, includeGridData: true,
      fields: "sheets(properties(title),data(startRow,startColumn,rowData(values(userEnteredValue))))" });
    return imageCells(data, isUnknownFlagUrl);
  };
  const ids = [...new Set([settings.season4SpreadsheetId, settings.season5SpreadsheetId].filter(Boolean))];
  const targets = [];
  for (const spreadsheetId of ids) targets.push({ spreadsheetId, cells: await read(spreadsheetId) });
  console.log(JSON.stringify({ apply, sheets: targets.map(({ spreadsheetId, cells }) => ({ spreadsheetId, cells: cells.length })) }));
  if (!apply || !targets.some((target) => target.cells.length)) return;
  const file = fs.readFileSync(path.join(config.rootDir, "assets/country-flags/Unknown Flag.png"));
  const hash = createHash("sha256").update(file).digest("hex");
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const directory = path.join(config.rootDir, "backups");
  fs.mkdirSync(directory, { recursive: true });
  const manifestPath = path.join(directory, `unknown-flag-${hash}.json`);
  let archive = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : null;
  if (!archive) {
    const message = await rest.post(Routes.channelMessages(config.channels.teamIcons), {
      body: { content: "Season V flag image: Unknown Flag.png", allowed_mentions: { parse: [] } },
      files: [{ name: "Unknown Flag.png", data: file }]
    });
    archive = { channel_id: config.channels.teamIcons, message_id: message.id, source_hash: hash };
    fs.writeFileSync(manifestPath, JSON.stringify(archive));
  }
  const message = await rest.get(Routes.channelMessage(archive.channel_id, archive.message_id));
  const url = message.attachments[0]?.url;
  if (!url) throw new Error("New flag archive has no attachment.");
  const response = await fetch(url);
  if (!response.ok || createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex") !== hash) throw new Error("Archived flag differs from the replacement asset.");
  fs.writeFileSync(path.join(directory, `unknown-flag-formulas-${Date.now()}.json`), JSON.stringify(targets));
  for (const { spreadsheetId, cells } of targets) {
    if (!cells.length) continue;
    const latest = new Map((await read(spreadsheetId)).map((cell) => [cell.range, cell.formula]));
    if (cells.some((cell) => latest.get(cell.range) !== cell.formula)) throw new Error("Sheet changed during preparation; retry to avoid overwriting another update.");
    const data = cells.map((cell) => ({ range: cell.range, values: [[cell.formula.replace(cell.url, url)]] }));
    await sheets.spreadsheets.values.batchUpdate({ spreadsheetId, requestBody: { valueInputOption: "USER_ENTERED", data } });
    const verified = new Map((await read(spreadsheetId)).map((cell) => [cell.range, cell.formula]));
    if (data.some((write) => verified.get(write.range) !== write.values[0][0])) throw new Error("Replacement formula verification failed.");
    console.log(JSON.stringify({ spreadsheetId, replacedAndVerified: data.length, ranges: data.map((write) => write.range) }));
  }
}
main().catch((error) => { adminLogger.error(adminError(error)); process.exitCode = 1; });
