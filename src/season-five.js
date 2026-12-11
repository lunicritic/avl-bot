const { teamsLayoutPlan } = require("./season-five-teams-layout");
const { google } = require("googleapis");
const config = require("./config");
const { contrastTextHex, writeSheetValues } = require("./sheets");
const { roleLocation, playerLocation } = require("./player-country");
const { cellWidth, fittedFontSize } = require("./sheet-text-fit");
const { playerSheetStyle } = require('./player-status');

const STATUS = Object.freeze({ red: "#F13A68", yellow: "#FBB304", green: "#38DB9E", blue: "#30A0FE" });
const EMPTY_HEADER = "#2D2D2D";
const SPREADSHEET_URL = config.googleSheets.season5SpreadsheetId ? `https://docs.google.com/spreadsheets/d/${config.googleSheets.season5SpreadsheetId}/edit` : null;

function seasonFiveTeamSheet(data, teamId) {
  const enrolled = data.seasonTeams.some((entry) => entry.season_id === "s5" && entry.team_id === teamId && entry.registration_status === "enrolled");
  const gid = enrolled ? process.env.S5_TEAMS_GID : process.env.S5_APPLICATIONS_GID;
  return { label: enrolled ? "Teams" : "Team Applications",
    url: gid && SPREADSHEET_URL ? `https://docs.google.com/spreadsheets/d/${config.googleSheets.season5SpreadsheetId}/edit?gid=${gid}#gid=${gid}` : SPREADSHEET_URL };
}

function normaliseS5Hex(value) {
  const text = String(value || "").trim().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(text)) throw new Error("Send a six-digit hex colour, for example #FF0060.");
  return `#${text.toUpperCase()}`;
}

function availableS5Slot(data) {
  const used = new Set(data.seasonTeams.filter((team) =>
    team.season_id === "s5" && team.status === "active"
  ).map((team) => Number(team.slot_number)));
  for (let slot = 1; slot <= 18; slot += 1) if (!used.has(slot)) return slot;
  throw new Error("All Season V application slots are full.");
}

function availableS5TeamsSlot(data) {
  const used = new Set(data.seasonTeams.filter((team) =>
    team.season_id === "s5" && team.status === "active" && team.registration_status === "enrolled"
  ).map((team) => Number(team.teams_slot_number)));
  for (let slot = 1; slot <= 8; slot += 1) if (!used.has(slot)) return slot;
  throw new Error("All eight Season V team slots are full.");
}

function s5TeamEligible(data, seasonTeam) {
  return seasonTeam?.status === "active" && seasonTeam.name_status === "green" &&
    data.rosterMemberships.filter((entry) => entry.season_id === "s5" &&
      entry.team_id === seasonTeam.team_id && entry.status === "active").length >= 6;
}

function s5BrickInUse(data, brick, exceptTeamId = null) {
  const normalized = String(brick?.brickColor || brick?.name || brick || "").trim().toLowerCase();
  return data.seasonTeams.some((entry) => {
    if (entry.season_id !== "s5" || entry.status !== "active" || entry.team_id === exceptTeamId) return false;
    const team = data.teams.find((candidate) => candidate.id === entry.team_id);
    return [team?.brick_color, team?.brick_name]
      .some((value) => String(value || "").trim().toLowerCase() === normalized);
  });
}

function rgb(hex) {
  const value = normaliseS5Hex(hex).slice(1);
  return {
    red: parseInt(value.slice(0, 2), 16) / 255,
    green: parseInt(value.slice(2, 4), 16) / 255,
    blue: parseInt(value.slice(4, 6), 16) / 255
  };
}

function column(index) {
  let result = "";
  for (let number = index; number > 0; number = Math.floor((number - 1) / 26)) {
    result = String.fromCharCode(65 + ((number - 1) % 26)) + result;
  }
  return result;
}

function slotAnchor(slot) {
  if (!Number.isInteger(slot) || slot < 1 || slot > 18) throw new Error(`Invalid Season V application slot ${slot}.`);
  return { row: 7 + Math.floor((slot - 1) / 6) * 18, col: 6 + ((slot - 1) % 6) * 13 };
}

function numberedTeamSlots(values, maximumSlot, sheetName) {
  const slots = new Map();
  for (const [row, cells] of values.entries()) {
    for (const [col, value] of cells.entries()) {
      const slot = Number(value);
      if (!Number.isInteger(slot) || slot < 1 || slot > maximumSlot) continue;
      // The number belongs to a team block only when the Captain and Vice
      // Captain labels are beneath it. Side-column numbers and roster positions
      // must never become write targets. This also follows moved rows/columns.
      if (values[row + 4]?.[col] !== "C" || values[row + 5]?.[col] !== "VC") continue;
      if (slots.has(slot)) throw new Error(`Duplicate Season V slot ${slot} in ${sheetName}.`);
      slots.set(slot, { row: row + 1, col: col + 1 });
    }
  }
  return slots;
}

function slotRows(values) {
  return numberedTeamSlots(values, 18, "TEAM APPS");
}

function teamsSlotRows(values) {
  return numberedTeamSlots(values, 8, "TEAMS");
}

function teamApplicationProjection(data, team, seasonTeam, guild) {
  const roster = data.rosterMemberships.filter((entry) =>
    entry.season_id === "s5" && entry.team_id === team.id && entry.status === "active"
  ).sort((a, b) => Number(a.roster_slot) - Number(b.roster_slot));
  if (roster.some((entry) => Number(entry.roster_slot) > 12)) {
    throw new Error(`Season V application slot ${seasonTeam.slot_number} has a roster position beyond row 22.`);
  }
  const users = Array.from({ length: 12 }, (_, index) => {
    const membership = roster.find((entry) => Number(entry.roster_slot) === index + 1);
    const person = membership && data.people.find((candidate) => candidate.id === membership.person_id);
    const member = person?.discord_id && guild?.members?.cache?.get(person.discord_id);
    return {
      name: person?.roblox_username || person?.display_name || "",
      ...playerLocation(data.state, person, member),
      ...playerSheetStyle(data, membership, person, member),
      bold: index < 2 && Boolean(membership)
    };
  });
  return {
    slot: Number(seasonTeam.slot_number), teamName: team.name,
    brick: String(team.brick_color || team.brick_name || ""),
    hex: normaliseS5Hex(team.hex_color || team.brick_hex || "#FFFFFF"),
    iconUrl: team.icon_url || "", nameStatus: seasonTeam.name_status || "yellow",
    rosterStatus: seasonTeam.registration_status === "enrolled" ? "blue" : roster.length >= 6 ? "green" : "red",
    users
  };
}

async function appendTeamSlotWrites({ sheetName, sheetId, anchor, projection, team, withIndicators, valueData, requests, flagUrls, options, sheet }) {
  const row = anchor.row + 1;
  const col = anchor.col;
  const set = (cell, value) => valueData.push({ range: `'${sheetName}'!${cell}`, values: [[value]] });
  const setImage = (cell, url) => {
    if (!url) return set(cell, "");
    valueData.push({ range: `'${sheetName}'!${cell}`, formula: true, values: [[`=IMAGE("${url.replace(/"/g, "%22")}")`]] });
  };
  const headerColor = projection?.hex || EMPTY_HEADER;
  set(`${column(col + 3)}${row}`, projection?.teamName.toUpperCase() || "TEAM NAME");
  const brick = projection?.brick || 1032;
  set(`${column(col + 3)}${row + 1}`, /^\d+$/.test(brick) ? Number(brick) : brick);
  const iconUrl = team && options.resolveTeamIcon ? await options.resolveTeamIcon(team) : projection?.iconUrl;
  setImage(`${column(col + 1)}${row}`, iconUrl);
  const format = (startRow, endRow, startColumn, endColumn, backgroundColor, textColor = null) => requests.push({ repeatCell: {
    range: { sheetId, startRowIndex: startRow - 1, endRowIndex: endRow, startColumnIndex: startColumn - 1, endColumnIndex: endColumn },
    cell: { userEnteredFormat: {
      backgroundColor: rgb(backgroundColor),
      ...(textColor ? { textFormat: {
        foregroundColor: rgb(textColor), foregroundColorStyle: { rgbColor: rgb(textColor) }
      } } : {})
    } },
    fields: "userEnteredFormat.backgroundColor" + (textColor
      ? ",userEnteredFormat.textFormat.foregroundColor,userEnteredFormat.textFormat.foregroundColorStyle" : "")
  } });
  if (withIndicators) {
    format(row, row + 1, col - 1, col - 1, STATUS[projection?.nameStatus] || STATUS.red);
    format(row + 2, row + 15, col - 1, col - 1, STATUS[projection?.rosterStatus] || STATUS.red);
  }
  format(row, row + 1, col, col + 10, headerColor, contrastTextHex(headerColor));
  const teamFontSize = await fittedFontSize(projection?.teamName.toUpperCase() || "TEAM NAME",
    cellWidth(sheet, row - 1, col + 2, 184), { family: "Tomorrow", maximum: 14 });
  requests.push({ repeatCell: {
    range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col + 2, endColumnIndex: col + 3 },
    cell: { userEnteredFormat: { textFormat: { fontSize: teamFontSize }, wrapStrategy: "CLIP" } },
    fields: "userEnteredFormat.textFormat.fontSize,userEnteredFormat.wrapStrategy"
  } });
  requests.push({ updateBorders: {
    range: { sheetId, startRowIndex: row - 1, endRowIndex: row + 1, startColumnIndex: col - 1, endColumnIndex: col + 10 },
    innerHorizontal: { style: "SOLID", color: rgb(headerColor) },
    innerVertical: { style: "SOLID", color: rgb(headerColor) }
  } });
  const users = projection?.users || Array.from({ length: 12 }, () => ({ name: "", flagAsset: null, relativeTimezone: "0", bold: false }));
  for (const [index, user] of users.entries()) {
    const textColor = user.textColor || (options.disabled ? '#787878' : '#FFFFFF');
    const backgroundColor = user.backgroundColor || (options.disabled ? '#131313' : '#1E1E1E');
    const rosterRow = row + 3 + index;
    const fontSize = await fittedFontSize(user.name, cellWidth(sheet, rosterRow - 1, col + 4, 120),
      { family: "Karla", maximum: 10, bold: user.bold, padding: 10 });
    if (user.flagAsset && !flagUrls.has(user.flagAsset)) {
      if (!options.resolveFlagImage) throw new Error("Season V flag image archive is not configured.");
      flagUrls.set(user.flagAsset, await options.resolveFlagImage(user.flagAsset));
    }
    const flagUrl = user.flagAsset ? flagUrls.get(user.flagAsset) : null;
    setImage(`${column(col + 3)}${rosterRow}`, flagUrl);
    set(`${column(col + 5)}${rosterRow}`, user.name);
    set(`${column(col + 9)}${rosterRow}`, /^[+-]?\d+$/.test(user.relativeTimezone) ? Number(user.relativeTimezone) : user.relativeTimezone);
    requests.push({ repeatCell: {
      range: { sheetId, startRowIndex: rosterRow - 1, endRowIndex: rosterRow, startColumnIndex: col + 4, endColumnIndex: col + 5 },
      cell: { userEnteredFormat: { textFormat: { bold: user.bold, fontSize,
        foregroundColor: rgb(textColor), foregroundColorStyle: { rgbColor: rgb(textColor) } },
        backgroundColor: rgb(backgroundColor), backgroundColorStyle: { rgbColor: rgb(backgroundColor) }, wrapStrategy: "CLIP" } },
      fields: "userEnteredFormat.textFormat.bold,userEnteredFormat.textFormat.fontSize,userEnteredFormat.textFormat.foregroundColor,userEnteredFormat.textFormat.foregroundColorStyle,userEnteredFormat.backgroundColor,userEnteredFormat.backgroundColorStyle,userEnteredFormat.wrapStrategy"
    } });
  }
}

async function hydrateRosterMembers(data, guild, teamId) {
  if (!guild?.members?.fetch) return;
  for (const membership of data.rosterMemberships.filter((entry) =>
    entry.season_id === "s5" && entry.team_id === teamId && entry.status === "active")) {
    const discordId = data.people.find((person) => person.id === membership.person_id)?.discord_id;
    if (discordId) {
      try { await guild.members.fetch({ user: discordId, force: true }); }
      catch (error) { if (Number(error.code) !== 10007) throw error; guild.members.cache?.delete(discordId); }
    }
  }
}

async function syncSeasonFiveTeamApplications(data, guild, options = {}) {
  if (data.season.id !== "s5") return { updated: 0 };
  const { clientEmail, privateKey, season5SpreadsheetId } = config.googleSheets;
  if (!season5SpreadsheetId || (!options.sheets && (!clientEmail || !privateKey))) throw new Error("Season V Google Sheets credentials or spreadsheet ID are missing.");
  const auth = options.sheets ? null : new google.auth.JWT({ email: clientEmail, key: privateKey.replace(/\\n/g, "\n"), scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = options.sheets || google.sheets({ version: "v4", auth });
  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: season5SpreadsheetId,
    fields: "sheets(properties(sheetId,title,gridProperties),merges,data(startColumn,columnMetadata(pixelSize)))" });
  const sheet = spreadsheet.data.sheets?.find((entry) => entry.properties?.title === "TEAM APPS");
  if (!sheet) throw new Error("The TEAM APPS tab was not found.");
  const grid = sheet.properties.gridProperties;
  const layout = await sheets.spreadsheets.values.get({ spreadsheetId: season5SpreadsheetId, range: `'TEAM APPS'!A1:${column(grid.columnCount)}${grid.rowCount}` });
  const rows = slotRows(layout.data.values || []);
  const valueData = [];
  const requests = [];
  const flagUrls = new Map();
  let updated = 0;
  const occupied = new Set(data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active")
    .map((entry) => Number(entry.slot_number)));
  for (const seasonTeam of data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active")) {
    const team = data.teams.find((entry) => entry.id === seasonTeam.team_id);
    if (!team) throw new Error(`Season V team ${seasonTeam.team_id} is missing from the team records.`);
    await hydrateRosterMembers(data, guild, team.id);
    const projection = teamApplicationProjection(data, team, seasonTeam, guild);
    const anchor = rows.get(projection.slot);
    if (!anchor) throw new Error(`Season V application slot ${projection.slot} was not found in TEAM APPS. Check its numbered header and C/VC roster labels.`);
    await appendTeamSlotWrites({ sheetName: "TEAM APPS", sheetId: sheet.properties.sheetId, anchor, projection, team,
      withIndicators: true, valueData, requests, flagUrls, options, sheet });
    updated += 1;
  }
  for (const slot of new Set(data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "disbanded")
    .map((entry) => Number(entry.slot_number)).filter((slot) => !occupied.has(slot)))) {
    const anchor = rows.get(slot);
    if (!anchor) throw new Error(`Disbanded Season V application slot ${slot} was not found in TEAM APPS; cleanup will retry.`);
    await appendTeamSlotWrites({ sheetName: "TEAM APPS", sheetId: sheet.properties.sheetId, anchor,
      projection: null, team: null, withIndicators: true, valueData, requests, flagUrls, options, sheet });
  }
  await writeSheetValues(sheets, season5SpreadsheetId, valueData);
  if (requests.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId: season5SpreadsheetId, requestBody: { requests } });
  return { updated };
}

async function syncSeasonFiveTeamsPage(data, guild, options = {}) {
  if (data.season.id !== "s5") return { updated: 0 };
  const { clientEmail, privateKey, season5SpreadsheetId } = config.googleSheets;
  if (!season5SpreadsheetId || (!options.sheets && (!clientEmail || !privateKey))) throw new Error("Season V Google Sheets credentials or spreadsheet ID are missing.");
  const auth = options.sheets ? null : new google.auth.JWT({ email: clientEmail, key: privateKey.replace(/\\n/g, "\n"), scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = options.sheets || google.sheets({ version: "v4", auth });
  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: season5SpreadsheetId,
    fields: "sheets(properties(sheetId,title,gridProperties),merges,data(startColumn,columnMetadata(pixelSize)))" });
  const sheet = spreadsheet.data.sheets?.find((entry) => entry.properties?.title === "TEAMS");
  if (!sheet) throw new Error("The TEAMS tab was not found.");
  const grid = sheet.properties.gridProperties;
  const layout = await sheets.spreadsheets.values.get({ spreadsheetId: season5SpreadsheetId, range: `'TEAMS'!A1:${column(grid.columnCount)}${grid.rowCount}` });
  const enrolled = data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active" && entry.registration_status === "enrolled");
  const layoutPlan = teamsLayoutPlan(teamsSlotRows(layout.data.values || []), sheet.properties.sheetId, enrolled.length,
    Math.max(...spreadsheet.data.sheets.map((entry) => entry.properties.sheetId)) + 1);
  if (layoutPlan.requests.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId: season5SpreadsheetId, requestBody: { requests: layoutPlan.requests } });
  const rows = layoutPlan.rows;
  const valueData = [];
  const requests = [...layoutPlan.styleRequests];
  const flagUrls = new Map();
  const occupied = new Set(data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active" && entry.registration_status === "enrolled")
    .map((entry) => Number(entry.teams_slot_number)));
  let updated = 0;
  for (const seasonTeam of data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active" && entry.registration_status === "enrolled")) {
    const team = data.teams.find((entry) => entry.id === seasonTeam.team_id);
    if (!team) throw new Error(`Season V team ${seasonTeam.team_id} is missing from the team records.`);
    const anchor = rows.get(Number(seasonTeam.teams_slot_number));
    if (!anchor) throw new Error(`Season V TEAMS slot ${seasonTeam.teams_slot_number} was not found.`);
    await hydrateRosterMembers(data, guild, team.id);
    const projection = teamApplicationProjection(data, team, seasonTeam, guild);
    projection.teamName = seasonTeam.teams_approved_name || team.name;
    await appendTeamSlotWrites({ sheetName: "TEAMS", sheetId: sheet.properties.sheetId, anchor, projection, team,
      withIndicators: false, valueData, requests, flagUrls, options, sheet });
    updated += 1;
  }
  for (const slot of [1, 2, 3, 4, 5, 6, 7, 8].filter((slot) => !occupied.has(slot))) {
    const anchor = rows.get(slot);
    if (!anchor) throw new Error(`Disbanded Season V TEAMS slot ${slot} was not found; cleanup will retry.`);
    await appendTeamSlotWrites({ sheetName: "TEAMS", sheetId: sheet.properties.sheetId, anchor,
      projection: null, team: null, withIndicators: false, valueData, requests, flagUrls,
      options: { ...options, disabled: !layoutPlan.expanded && slot >= 7 }, sheet });
  }
  // Restore the exact disabled palette after clearing empty blocks.
  if (!layoutPlan.expanded) requests.push(...layoutPlan.styleRequests);
  await writeSheetValues(sheets, season5SpreadsheetId, valueData);
  if (requests.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId: season5SpreadsheetId, requestBody: { requests } });
  return { updated };
}

module.exports = { STATUS, SPREADSHEET_URL, seasonFiveTeamSheet, availableS5Slot, availableS5TeamsSlot, normaliseS5Hex,
  roleLocation, s5BrickInUse, s5TeamEligible, slotAnchor, slotRows, teamsSlotRows, syncSeasonFiveTeamApplications,
  syncSeasonFiveTeamsPage, teamApplicationProjection };
