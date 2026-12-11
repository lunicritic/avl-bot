// Only cache successful Bloxlink ownership checks, scoped to the Discord nickname.
const { setTimeout: delay } = require('node:timers/promises');
const username = /^[a-z0-9_]{3,20}$/i;
function nicknameUsername(value) {
  const nickname = String(value || '').trim();
  const name = /\(@([a-z0-9_]{3,20})\)/i.exec(nickname)?.[1] || nickname;
  return username.test(name) ? name.toLowerCase() : '';
}
const pending = () => Error('Roblox account verification is pending. No replacement account has been selected.');

function createBloxlinkAccountResolver({ lookup, byUsername, ttlMs = 5 * 60_000, timeoutMs = 2500, capacity = 1000 }) {
  const verified = new Map();
  const inflight = new Map();
  async function verify(guildId, discordId, nickname, signal) {
    if (nickname) {
      const account = await byUsername(nickname, signal);
      if (!account?.id || account.name?.toLowerCase() !== nickname.toLowerCase()) throw pending();
      const reverse = await lookup(guildId, 'roblox-to-discord', String(account.id), signal);
      if (!reverse?.discordIDs?.some(id => String(id) === discordId)) throw pending();
      return String(account.id);
    }
    const forward = await lookup(guildId, 'discord-to-roblox', discordId, signal);
    const id = forward?.robloxId || forward?.robloxID;
    if (!id) throw pending();
    return String(id);
  }
  return async function resolve(guildId, discordId, nickname) {
    discordId = String(discordId);
    nickname = nicknameUsername(nickname);
    const key = JSON.stringify([guildId, discordId, nickname]);
    const cached = verified.get(key);
    if (cached?.until > Date.now()) return cached.id;
    if (inflight.has(key)) return inflight.get(key);
    if (inflight.size >= 12) throw pending();
    const controller = new AbortController();
    const timeout = delay(timeoutMs, undefined, { signal: controller.signal }).then(() => {
      controller.abort();
      throw pending();
    });
    const request = Promise.race([verify(guildId, discordId, nickname, controller.signal), timeout])
      .then(id => {
        verified.delete(key);
        if (verified.size >= capacity) verified.delete(verified.keys().next().value);
        verified.set(key, { id, until: Date.now() + ttlMs });
        return id;
      }).finally(() => { controller.abort(); inflight.delete(key); });
    inflight.set(key, request);
    return request;
  };
}

async function robloxAccountByUsername(username, signal = AbortSignal.timeout(5000)) {
  const response = await fetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: false })
  });
  if (!response.ok) throw Error('Roblox username lookup failed (' + response.status + ').');
  const payload = await response.json();
  return payload?.data?.[0] || null;
}

function createGuildBloxlinkResolver(apiKey) {
  return createBloxlinkAccountResolver({
    byUsername: robloxAccountByUsername,
    lookup: async (guildId, direction, id, signal) => {
      const url = 'https://api.blox.link/v4/public/guilds/' + encodeURIComponent(guildId) + '/' + direction + '/' + encodeURIComponent(id);
      const response = await fetch(url, { headers: { Authorization: apiKey }, signal, redirect: 'error' });
      if (!response.ok) throw Error('Bloxlink verification is pending (' + response.status + ').');
      return response.json();
    }
  });
}

module.exports = { createBloxlinkAccountResolver, createGuildBloxlinkResolver, nicknameUsername, robloxAccountByUsername };
