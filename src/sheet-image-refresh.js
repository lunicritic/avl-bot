const { isDiscordAttachmentUrl } = require("./team-icon-archive");

function nextSheetImageRefreshAt(urls = [], now = Date.now()) {
  let next = now + 60 * 60 * 1000;
  for (const value of urls) {
    if (!isDiscordAttachmentUrl(value)) continue;
    const expiry = new URL(value).searchParams.get("ex");
    if (!expiry || !/^[0-9a-f]+$/i.test(expiry)) continue;
    const expiresAt = parseInt(expiry, 16) * 1000;
    if (Number.isSafeInteger(expiresAt)) next = Math.min(next, expiresAt - 30 * 60 * 1000);
  }
  return Math.max(now, next);
}

module.exports = { nextSheetImageRefreshAt };
