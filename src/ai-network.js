// Public web reads use pinned DNS resolution and never carry integration credentials.
const https = require('node:https');
const dns = require('node:dns').promises;
const { BlockList, isIP } = require('node:net');
const blocked = new BlockList();
for (const [address, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) blocked.addSubnet(address, prefix, 'ipv4');
const globalV6 = new BlockList(); globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList(); blockedV6.addSubnet('2001::', 23, 'ipv6'); blockedV6.addSubnet('2002::', 16, 'ipv6');
function publicAddress(address) {
  return isIP(address) === 4 ? !blocked.check(address, 'ipv4') : isIP(address) === 6 && globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
}
async function publicRead(input, { signal, maxBytes = 2000000, redirects = 0, accept = 'text/html,text/plain,application/json,application/xml' } = {}) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw Error('Use a public HTTPS URL without credentials.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await dns.lookup(host, { all: true });
  if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw Error('Private and reserved network addresses are unavailable.');
  const resolved = addresses[0];
  const result = await new Promise((resolve, reject) => {
    const request = https.get(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
      headers: { 'User-Agent': 'AVL-Bot/1.0', Accept: accept },
      lookup: (_host, options, cb) => options.all ? cb(null, [resolved]) : cb(null, resolved.address, resolved.family)
    }, response => {
      const chunks = []; let size = 0;
      response.on('error', reject);
      response.on('data', chunk => { size += chunk.length; if (size > maxBytes) { response.destroy(); reject(Error('Page exceeds download size; choose a smaller resource.')); } else chunks.push(chunk); });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    request.on('error', reject);
  });
  if ([301,302,303,307,308].includes(result.status)) {
    if (redirects >= 5) throw Error('Too many redirects.');
    return publicRead(new URL(result.headers.location, url), { signal, maxBytes, redirects: redirects + 1, accept });
  }
  if (result.status !== 200) throw Error(`Web request returned HTTP ${result.status}.`);
  return { ...result, url: url.href };
}
function pageText(body) {
  return body.toString('utf8').replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}
module.exports = { publicAddress, publicRead, pageText };
