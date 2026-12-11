require("dotenv").config({ quiet: true });

const { google } = require("googleapis");
const { REST, Routes } = require("discord.js");
const config = require("../src/config");
const { initDataStore, loadData } = require("../src/data");
const { closePool } = require("../src/database");
const { archivedAttachment, canonicalDiscordAttachmentUrl } = require("../src/team-icon-archive");
const { imageCells } = require("../src/sheet-image-cells");

async function main() {
  const apply = process.argv.includes("--apply");
  const unknown = process.argv.slice(2).filter((arg) => arg !== "--apply");
  if (unknown.length) throw new Error(`Unknown arguments: ${unknown.join(", ")}`);
  await initDataStore({ ensureSchema: false });
  const data = loadData();
  const settings = config.googleSheets;
  const sheets = google.sheets({ version: "v4", auth: new google.auth.JWT({
    email: settings.clientEmail, key: settings.privateKey.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  }) });
  const spreadsheetId = settings.season5SpreadsheetId;
  const read = async () => (await sheets.spreadsheets.get({
    spreadsheetId, ranges: ["'TEAM APPS'", "'TEAMS'"], includeGridData: true,
    fields: "sheets(properties(title),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue))))"
  })).data;
  const cells = imageCells(await read());
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const index = new Map();
  const references = [
    ...data.teams.filter((team) => team.icon_archive_message_id),
    ...Object.entries(data.state.s5_flag_images || {}).map(([name, flag]) => ({
      icon_archive_channel_id: flag.channel_id, icon_archive_message_id: flag.message_id,
      icon_archive_filename: name
    }))
  ];
  const channelIds = new Set(cells.map((cell) => new URL(cell.url).pathname.split("/")[2]));
  const messages = new Map();
  for (const reference of references) {
    if (!channelIds.has(reference.icon_archive_channel_id)) continue;
    const key = `${reference.icon_archive_channel_id}/${reference.icon_archive_message_id}`;
    if (!messages.has(key)) messages.set(key, await rest.get(Routes.channelMessage(reference.icon_archive_channel_id, reference.icon_archive_message_id)));
    const attachment = archivedAttachment(messages.get(key), reference);
    if (!attachment?.url) throw new Error(`Missing archive attachment: ${key}`);
    index.set(canonicalDiscordAttachmentUrl(attachment.url), attachment.url);
    if (reference.icon_url) index.set(canonicalDiscordAttachmentUrl(reference.icon_url), attachment.url);
  }
  const writes = [];
  const checked = new Set();
  for (const cell of cells) {
    const fresh = index.get(canonicalDiscordAttachmentUrl(cell.url));
    if (!fresh) throw new Error(`No archive reference for ${cell.range}; no cells have been changed.`);
    if (!checked.has(fresh)) {
      const response = await fetch(fresh, { signal: AbortSignal.timeout(30000) });
      const contentType = response.headers.get("content-type") || "";
      await response.body?.cancel();
      if (!response.ok || !contentType.startsWith("image/")) throw new Error(`Image is unavailable for ${cell.range}: HTTP ${response.status}, ${contentType}`);
      checked.add(fresh);
    }
    writes.push({ range: cell.range, values: [[cell.formula.replace(cell.url, fresh)]] });
  }
  const expired = cells.filter((cell) => {
    const ex = new URL(cell.url).searchParams.get("ex");
    return ex && parseInt(ex, 16) * 1000 <= Date.now();
  }).length;
  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", imageCells: cells.length, expired, uniqueImagesVerified: checked.size }));
  if (apply && writes.length) {
    // Re-read before writing so a concurrent roster/icon edit cannot be overwritten.
    const current = new Map(imageCells(await read()).map((cell) => [cell.range, cell.formula]));
    if (cells.some((cell) => current.get(cell.range) !== cell.formula)) throw new Error("Image cells changed during verification; retry re-indexing.");
    await sheets.spreadsheets.values.batchUpdate({ spreadsheetId, requestBody: { valueInputOption: "USER_ENTERED", data: writes } });
    const verified = new Map(imageCells(await read()).map((cell) => [cell.range, cell]));
    for (const write of writes) {
      const cell = verified.get(write.range);
      if (cell?.formula !== write.values[0][0] || cell.error) throw new Error(`Sheet verification failed at ${write.range}: ${cell?.error?.message || "formula mismatch"}`);
    }
    console.log(`Verified ${writes.length} refreshed image formulas across TEAM APPS and TEAMS. Image rendering should also be checked in the browser.`);
  }
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(closePool);
module.exports = { imageCells };
