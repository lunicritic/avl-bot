const fs = require("fs");
const path = require("path");

const FLAG_DIRECTORY = path.join(__dirname, "..", "assets", "country-flags");
const flagFiles = new Map(fs.readdirSync(FLAG_DIRECTORY)
  .filter((name) => name.toLowerCase().endsWith(".png"))
  .map((name) => [key(name.slice(0, -4)), name]));
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const aliases = {
  gb: "United Kingdom", kr: "South Korea", kp: "North Korea", us: "United States",
  ru: "Russia", tr: "Turkey", tw: "Taiwan", vn: "Vietnam", cz: "Czechia",
  ci: "Ivory Coast", cd: "Democratic Republic of the Congo", cg: "Republic of the Congo",
  va: "Vatican City", sz: "Eswatini", mm: "Myanmar (Burma)", cv: "Cape Verde"
};

function key(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

function regionFromEmoji(value) {
  const match = String(value || "").match(/([\u{1F1E6}-\u{1F1FF}]{2})/u);
  if (!match) return null;
  return [...match[1]].map((symbol) => String.fromCharCode(symbol.codePointAt(0) - 0x1f1e6 + 65)).join("");
}

function flagFileForRole(roleName) {
  const name = String(roleName || "");
  if (name.includes("🌐") || /^International$/i.test(name.trim())) return "Unknown Flag.png";
  const label = name.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "")
    .replace(/\bflag\b/gi, "").trim();
  const direct = flagFiles.get(key(label));
  if (direct) return direct;
  const region = regionFromEmoji(name);
  if (!region) return null;
  return flagFiles.get(key(aliases[region.toLowerCase()] || regionNames.of(region))) || "Unknown Flag.png";
}

function teamsDivider(roles, configuredId = null) {
  if (configuredId && roles.get?.(configuredId)) return roles.get(configuredId);
  return [...roles.values()].find((role) =>
    /^\s*[-⎯—–_]{2,}\s*teams\s*[-⎯—–_]{2,}\s*$/i.test(role.name)) || null;
}

module.exports = { FLAG_DIRECTORY, flagFileForRole, teamsDivider };
