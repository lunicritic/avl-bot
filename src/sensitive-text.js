'use strict';

// This boundary applies only to diagnostic/AI copies. Never transform the
// original Discord request, stored match link, credentials or Error instance.
function createRedactor(env = process.env) {
  const secrets = new Set();
  for (const [key, secret] of Object.entries(env)) {
    if (typeof secret !== 'string' || secret.length < 8 ||
        !/(TOKEN|SECRET|PASSWORD|(?:^|_)KEY$|PRIVATE_KEY|API_KEY|DATABASE_URL|CONNECTION_STRING|WEBHOOK_URL)/i.test(key)) continue;
    secrets.add(secret);
    if (/WEBHOOK_URL/i.test(key)) {
      const token = /\/webhooks\/\d+\/([\w.-]{8,})/i.exec(secret)?.[1];
      if (token) secrets.add(token);
    }
  }
  return text => {
    let value = String(text);
    for (const secret of secrets) value = value.split(secret).join('[REDACTED]');
    return value
      .replace(/(?:https?:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?)?\/(?:webhooks|interactions)\/\d+\/[\w.-]+(?:\?[^\s<>"'\\)]*)?/gi, '[REDACTED WEBHOOK]')
      .replace(/\b(?:https?:\/\/)?(?:www\.)?roblox\.com\/(?:share(?:-links)?\/?\?|games\/)[^\s<>"'`\\)]*/gi, match =>
      /[?&](?:privateServerLinkCode|linkCode)=/i.test(match) || /\/share(?:-links)?\/?\?[^\s]*\bcode=/i.test(match) ? '[REDACTED PRIVATE SERVER LINK]' : match)
      .replace(/(\bprivateServerLinkCode=)[\w%-]+/gi, '$1[REDACTED]')
      .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]')
      .replace(/\b(?:sk-[A-Za-z0-9_-]{20,}|mfa\.[\w-]{30,}|[\w-]{24,}\.[\w-]{6}\.[\w-]{25,})\b/g, '[REDACTED TOKEN]')
      .replace(/(\b(?:password|secret|token|api[_-]?key)\s*[:=]\s*["'])([^"'\r\n]{16,})(["'])/gi, '$1[REDACTED]$3')
      .replace(/(\b(?:Bearer|Basic)\s+)[\w.+/=~-]{8,}/gi, '$1[REDACTED]')
      .replace(/(\b(?:postgres(?:ql)?|rediss?):\/\/)[^/\s<>"'\\]+@/gi, '$1[REDACTED]@');
  };
}

function redact(text, env = process.env) {
  return createRedactor(env)(text);
}

// JSON.stringify honors Discord objects' toJSON methods before the copy is
// filtered. JSON.parse's reviver also masks sensitive strings used as map keys.
function redactJson(value, env = process.env, hiddenKey) {
  const clean = createRedactor(env);
  const serialized = JSON.stringify(value, (key, item) => {
    if (hiddenKey?.test(key)) return '[REDACTED]';
    if (typeof item === 'bigint') return String(item);
    return typeof item === 'string' ? clean(item) : item;
  });
  return JSON.parse(serialized, (_key, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    for (const key of Object.keys(item)) {
      const visible = clean(key);
      if (key !== visible) {
        Object.defineProperty(item, visible, { value: item[key], enumerable: true, configurable: true, writable: true });
        delete item[key];
      }
    }
    return item;
  });
}
module.exports = { redact, redactJson };
