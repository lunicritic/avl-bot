const { flagFileForRole } = require('./country-flags');
const recovered = require('../assets/player-country-history.json');
const UNKNOWN_FLAG = 'Unknown Flag.png';

function roleLocation(member) {
  const roles = [...(member?.roles?.cache?.values?.() || [])];
  const flags = [...new Set(roles.map(role => flagFileForRole(role.name)).filter(Boolean))];
  // A specific country takes precedence over the generic International role.
  const countries = flags.filter(flag => flag !== UNKNOWN_FLAG);
  const flagAsset = countries.length === 1 ? countries[0] : flags.length === 1 ? flags[0] : null;
  const offset = roles.map(role => /(?:GMT|UTC)\s*([+-])\s*(\d{1,2})(?!\d)/i.exec(role.name)).find(Boolean);
  const hours = offset ? (offset[1] === '-' ? -1 : 1) * Number(offset[2]) - 10 : 0;
  return { flagAsset, relativeTimezone: hours > 0 ? `+${hours}` : String(hours) };
}

// Stored in the existing state document (PostgreSQL in production). Removing a
// country role must not erase the last selection needed after a member leaves.
function countryProfiles(state, members, now = new Date().toISOString()) {
  const profiles = { ...recovered, ...(state.player_country_profiles || {}) };
  for (const member of members.values()) {
    if (!member?.id || member.partial || !member.roles?.cache) continue;
    const location = roleLocation(member);
    const previous = profiles[member.id];
    if (!location.flagAsset) continue;
    if (previous?.flag_asset === location.flagAsset && previous?.relative_timezone === location.relativeTimezone && previous?.source === 'discord_roles') continue;
    profiles[member.id] = { flag_asset: location.flagAsset, relative_timezone: location.relativeTimezone,
      observed_at: now, source: 'discord_roles' };
  }
  return profiles;
}

function playerLocation(state, person, member) {
  if (!person) return { flagAsset: null, relativeTimezone: '0' };
  if (member && !member.partial) {
    const current = roleLocation(member);
    return { ...current, flagAsset: current.flagAsset || UNKNOWN_FLAG };
  }
  const saved = state?.player_country_profiles?.[person.discord_id] || recovered[person.discord_id];
  return { flagAsset: saved?.flag_asset || UNKNOWN_FLAG, relativeTimezone: saved?.relative_timezone || '0' };
}

module.exports = { UNKNOWN_FLAG, roleLocation, countryProfiles, playerLocation };
