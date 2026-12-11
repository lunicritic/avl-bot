const sharp = require("sharp");
const { escapeMarkdown } = require("discord.js");
const templates = require("../assets/season-v/application-messages.json");
const { AVATAR_PATH } = require("./webhook-branding");
const SEASON_FIVE_THEME = "Universities";

const PANEL_CONTENT = `# Season V Team Applications
Apply your team here for AVL Season V!

Season V will follow an **open applications** system:

- Players will be free to register their team and start transacting right away
- Season eligibility will depend on meeting the following requirements:
   - Having at least **6 players** on your team
   - Ensure your team name **matches the current theme**
   -# - If team name is validated, will be eligible for Season V team
- Once 6 to 8 eligible teams have signed up, Season V will be ready to commence

**Please note that this is an __OCE__ league**, and that as Captain, you agree to follow AVL league rules and guidelines. Only the main Captain can register the team, with Vice Captain and subsequent roster players to be added afterwards.
Once you have submitted these, your team will be auto-enrolled in [AVL Season V Spreadsheet > Team Applications](<${process.env.S5_PUBLIC_SHEET_URL || "https://example.invalid/configure/s5-public-sheet-url"}>), after which you can begin transacting players.

Contact the organizers for this season’s prize information.
Sign up for AVL Season V now! 🏆
-# ‎ ‎`;

const WELCOME_CONTENT = `## Welcome to Season V Team Applications!
This ticket is to enrol your team into AVL Season V.

**Please note that this is an __OCE__ league**, and that as Captain, you agree to follow league rules and guidelines.

AVL Season V uses an automated team applications system:
- Input your team details in the following prompts (team name, brickcolor, HEX, icon)
- Once submitted, your team will be enrolled in [AVL Season V Spreadsheet > Team Applications](<${process.env.S5_PUBLIC_SHEET_URL || "https://example.invalid/configure/s5-public-sheet-url"}>)
- Staff will manually approve your team name/team eligibility (ensure your team name matches the theme)
- Begin transacting right away — get at least 6 or more players for Season V!

Please note that you must be the **Main Captain** to apply a team, you cannot apply on behalf of another captain or team unless captain transferral is mutually accepted.
-# ‎ ‎`;

function applicationMembership(data, discordId) {
  const people = new Set(data.people.filter((person) => person.discord_id === discordId).map((person) => person.id));
  return data.seasonTeams.find((team) => team.season_id === data.season.id && team.status === "active" &&
    (people.has(team.captain_person_id) || data.rosterMemberships.some((member) =>
      member.season_id === data.season.id && member.team_id === team.team_id && member.status === "active" && people.has(member.person_id))));
}

function submittedApplicationMessage(application) {
  return {
    flags: 32768,
    components: [{ type: 17, accent_color: 0x38DB9E, components: [{ type: 10,
      content: `-# AVL Season V Team Applications\n## Application Submitted!\n**${escapeMarkdown(application.name)}** is registered in TEAM APPS. You can now transact players using your temporary team role.\n\nOnce your team name is approved and you have at least six players, you will receive an **Enter Season V** button in #custom-transactions. Your Captain must press it to enter the season.\n\nThis application will close in **5 minutes** (<t:${Math.floor(new Date(application.closes_at).getTime() / 1000)}:R>).`
    }] }],
    allowedMentions: { parse: [] },
    nonce: application.channel_id,
    enforceNonce: true
  };
}

async function colourPixel(hex) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error("A six-digit team colour is required.");
  return sharp({ create: { width: 100, height: 100, channels: 3, background: hex } }).png().toBuffer();
}

// Substitute each template string once: applicant input is never interpreted as a template.
function substitute(value, fields) {
  if (typeof value === "string") return value.replace(/\{\{(\w+)\}\}/g, (_, key) => String(fields[key] ?? ""));
  if (Array.isArray(value)) return value.map((entry) => substitute(entry, fields));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, substitute(entry, fields)]));
  return value;
}

async function applicationMessage(application, { recordedStep, skipped = false, theme, iconUrl } = {}) {
  const step = recordedStep || application.step;
  const index = recordedStep ? ({ 1: 1, 2: 3, 3: skipped ? 6 : 5, 4: 8 })[step] : ({ 1: 0, 2: 2, 3: 4, 4: 7, 5: 9 })[step];
  if (index === undefined) throw new Error("Unknown application step.");
  const payload = substitute(templates[index], {
    owner: application.owner_id, name: application.name, theme: theme || SEASON_FIVE_THEME,
    brick: application.brick_color || application.brick_name,
    brickLabel: [application.brick_color, application.brick_name].filter(Boolean).join(" - "),
    hex: application.hex_color, icon: iconUrl || application.icon_url
  });
  const colour = recordedStep === 2 ? application.brick_hex
    : recordedStep === 3 || (!recordedStep && step === 5) ? application.hex_color || application.brick_hex : null;
  if (colour) {
    const container = payload.components.find((component) => component.type === 17);
    const index = !recordedStep && step === 5 ? 2 : 0;
    if (container.components[index].type === 10) container.components[index] = { type: 9, components: [container.components[index]] };
    container.components[index].accessory = { type: 11, media: { url: "attachment://team-colour.png" } };
    payload.files = [{ attachment: await colourPixel(colour), name: "team-colour.png" }];
  }
  if (!recordedStep) payload.files = [...(payload.files || []), { attachment: AVATAR_PATH, name: "avl-s5.png" }];
  payload.allowedMentions = { parse: [], users: recordedStep ? [] : [application.owner_id] };
  return payload;
}

module.exports = { SEASON_FIVE_THEME, PANEL_CONTENT, WELCOME_CONTENT, applicationMembership, applicationMessage, submittedApplicationMessage, colourPixel };
