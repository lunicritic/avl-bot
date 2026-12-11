const { escapeMarkdown } = require('discord.js');
const template = require('../assets/season-v/application-modal.json');
const { normaliseS5Hex, SPREADSHEET_URL, STATUS } = require('./season-five');
const { AVATAR_PATH } = require('./webhook-branding');
const { applicationMembership } = require('./season-five-application-messages');

function previewMembership(data, userId) {
  return process.env.S5_APPLICATION_PREVIEW_USER_ID && userId === process.env.S5_APPLICATION_PREVIEW_USER_ID ? applicationMembership(data, userId) : null;
}

const OPEN_ID = 's5app:modal:open';
const SUBMIT_ID = 's5app:modal:submit';
function applicationModal() { return JSON.parse(JSON.stringify(template)); }

async function validateModal(fields, { resolveBrick, uniqueName, brickInUse }) {
  const errors = {}, values = {};
  const name = String(fields.name || '').trim().replace(/\s+/g, ' ');
  try {
    if (!name || [...name].length > 20) throw Error('Use between 1 and 20 characters.');
    if (/[\p{Cc}\p{Cf}]/u.test(name)) throw Error('Remove invisible or control characters.');
    uniqueName(name); values.name = name;
  } catch (error) { errors.name = error.message; }
  try {
    if (!/^\d+$/.test(String(fields.brick || '').trim())) throw Error('Enter a Roblox BrickColor number, for example 1004.');
    const brick = await resolveBrick(fields.brick.trim());
    if (brickInUse(brick)) throw Error('This BrickColor is already claimed by another Season V team.');
    Object.assign(values, { brick_color: brick.brickColor, brick_name: brick.name, brick_hex: brick.hex });
  } catch (error) { errors.brick = error.message; }
  try { values.hex_color = normaliseS5Hex(fields.hex); }
  catch { errors.hex = 'Enter six hexadecimal digits, with or without # (for example #FF0000 or FF0000).'; }
  const icon = fields.icon;
  if (!icon || !String(icon.contentType || '').startsWith('image/') || icon.size > 10 * 1024 * 1024) {
    errors.icon = 'Upload a team icon image no larger than 10 MB.';
  }
  return { errors, values };
}

function notification(application) {
  const accepted = ['submitted', 'preview_submitted'].includes(application.status);
  const errors = application.validation_errors || {};
  const safe = value => escapeMarkdown(String(value || 'Not provided').slice(0, 300));
  const field = (key, label, value) => ({ name: label, value: errors[key]
    ? `❌ ${safe(errors[key])}` : `✅ ${safe(value)}`, inline: true });
  const embed = {
    author: { name: 'AVL Season V — Team Applications', icon_url: 'attachment://avl-s5.png' },
    title: accepted ? 'Team registered — name approval pending' : 'Application not submitted',
    color: parseInt((accepted ? STATUS.yellow : STATUS.red).slice(1), 16),
    description: (accepted
      ? 'Your temporary team has been created. You can start transacting players. Council will review the team name against the Universities theme; at least six players are required for season eligibility.'
      : 'No team was created. Correct the fields below and press Apply again.') +
      `\n\n[AVL Season V Spreadsheet > Team Applications](<${SPREADSHEET_URL}>)`,
    fields: [field('name', 'Team Name', application.name),
      field('brick', 'BrickColor', application.brick_color), field('hex', 'HEX', application.hex_color),
      { name: 'Team Icon', value: errors.icon ? `❌ ${safe(errors.icon)}` : application.icon_url ? '✅ Refer to thumbnail' : 'Required — not provided', inline: true },
      { name: 'Application Status', value: accepted ? 'Registered • Name: Pending • Roster: 1/6' : 'Not registered', inline: true }],
    footer: { text: `Team application submitted by ${application.owner_tag || application.owner_id}` },
    timestamp: application.submitted_at || application.opened_at
  };
  if (errors.application) embed.description = `${safe(errors.application)}\n\n${embed.description}`;
  if (application.preview) {
    embed.title = `Preview — ${embed.title}`;
    embed.description = '**Simulation only. No team, role, roster or spreadsheet changes were made.**\n\n' + embed.description
      .replace('Your temporary team has been created. You can start transacting players.', 'A valid application would create a temporary team and allow player transactions.');
    embed.fields.at(-1).value = accepted ? 'Simulated registration • Name: Pending • Roster: 1/6' : 'Simulated rejection';
  }
  if (application.icon_url) embed.thumbnail = { url: application.icon_url };
  return { content: `<@${application.owner_id}>`, embeds: [embed],
    files: [{ attachment: AVATAR_PATH, name: 'avl-s5.png' }],
    allowedMentions: { parse: [], users: [application.owner_id] },
    nonce: application.number, enforceNonce: true };
}

module.exports = { OPEN_ID, SUBMIT_ID, applicationModal, validateModal, notification, previewMembership };
