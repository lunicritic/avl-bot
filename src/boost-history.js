const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function totalBoostWeeks(periods, now = Date.now()) {
  const total = periods.reduce((sum, period) => {
    const start = Date.parse(period.started_at);
    const end = period.ended_at ? Date.parse(period.ended_at) : now;
    return sum + (Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : 0);
  }, 0);
  return Math.floor(total / WEEK_MS);
}

function reconcileBoostRecord(record, premiumSince, now = new Date()) {
  const periods = (record?.periods || []).map((period) => ({ ...period }));
  const active = periods.find((period) => !period.ended_at);
  let event = null;
  if (premiumSince && !active) {
    periods.push({ started_at: new Date(premiumSince).toISOString(), ended_at: null });
    event = "started";
  } else if (!premiumSince && active) {
    active.ended_at = now.toISOString();
    event = "ended";
  }
  return { record: { ...record, periods, last_seen_at: now.toISOString() }, event, weeks: totalBoostWeeks(periods, now.getTime()) };
}

module.exports = { reconcileBoostRecord, totalBoostWeeks };
