const assert = require('assert/strict');
const sharp = require('sharp');
const { countryProfiles, playerLocation, roleLocation, UNKNOWN_FLAG } = require('../src/player-country');
const { teamApplicationProjection } = require('../src/season-five');
const member = (names, extra = {}) => ({ id: 'user', roles: { cache: new Map(names.map(name => [name, { name }])) }, ...extra });
const person = { id: 'person', discord_id: 'user', roblox_username: 'Player' };
const observe = (state, value) => ({ ...state, player_country_profiles: countryProfiles(state, new Map([[value.id, value]]), '2026-10-27T00:00:00Z') });

async function main() {
  const initial = observe({}, member(['🇦🇺', 'GMT+12']));
  const restarted = JSON.parse(JSON.stringify(initial));
  assert.deepEqual(playerLocation(restarted, person, null), { flagAsset: 'Australia.png', relativeTimezone: '+2' });
  assert.deepEqual(countryProfiles(restarted, new Map()), restarted.player_country_profiles, 'bulk absence does not erase departed profiles');
  const changed = observe(restarted, member(['🇳🇿']));
  assert.equal(playerLocation(changed, person, null).flagAsset, 'New Zealand.png', 'newest selection wins');
  assert.deepEqual(observe(changed, member([], { partial: true })), changed, 'partial departure preserves history');
  assert.deepEqual(observe(changed, member([])), changed, 'role removal retains last enabled flag');
  assert.equal(playerLocation(changed, person, member([])).flagAsset, UNKNOWN_FLAG, 'present member with no selection is unknown');
  assert.equal(playerLocation(changed, person, member(['🇯🇵'])).flagAsset, 'Japan.png', 'live role takes precedence over stored profile');
  assert.equal(playerLocation(observe(changed, member(['🌐'])), person, null).flagAsset, UNKNOWN_FLAG, 'explicit International selection replaces old country');
  assert.equal(playerLocation({}, person, null).flagAsset, UNKNOWN_FLAG, 'no evidence never invents a country');
  assert.equal(playerLocation({}, null, null).flagAsset, null, 'empty slots have no flag');
  assert.equal(roleLocation(member(['🌐', '🇦🇺'])).flagAsset, 'Australia.png');
  assert.equal(roleLocation(member(['🇦🇺', '🇳🇿'])).flagAsset, null, 'ambiguous multiple countries are not guessed');
  assert.equal(roleLocation(member(['International'])).flagAsset, UNKNOWN_FLAG);

  const data = { state: restarted, people: [person], rosterMemberships: [{ season_id: 's5', team_id: 'team', person_id: person.id, status: 'active', roster_slot: 1 }] };
  const projection = teamApplicationProjection(data, { id: 'team', name: 'Team' }, { slot_number: 1 }, { members: { cache: new Map() } });
  assert.equal(projection.users[0].flagAsset, 'Australia.png');
  assert.equal(projection.users[1].flagAsset, null);
  const unknown = teamApplicationProjection({ ...data, state: {} }, { id: 'team', name: 'Team' }, { slot_number: 1 }, null);
  assert.equal(unknown.users[0].flagAsset, UNKNOWN_FLAG);

  const reference = await sharp('assets/country-flags/Australia.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const flag = await sharp('assets/country-flags/Unknown Flag.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(flag.info.width, reference.info.width);
  assert.equal(flag.info.height, reference.info.height);
  for (let i = 3; i < flag.data.length; i += 4) assert.equal(flag.data[i], reference.data[i], 'corner transparency must match the flag set');
  console.log('Country persistence, departure/rejoin, unknown fallback, projection and flag dimensions/alpha tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
