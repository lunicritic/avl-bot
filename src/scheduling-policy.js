const RESCHEDULE_CUTOFF_SECONDS = 60 * 60;

function rescheduleCutoffTimestamp(startTimestamp) {
  const timestamp = Number(startTimestamp);

  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }

  return timestamp - RESCHEDULE_CUTOFF_SECONDS;
}

function rescheduleCutoffDate(startTimestamp) {
  const timestamp = rescheduleCutoffTimestamp(startTimestamp);
  return timestamp === null ? null : new Date(timestamp * 1000);
}

function isRescheduleCutoffReached(startTimestamp, now = new Date()) {
  const cutoff = rescheduleCutoffDate(startTimestamp);
  const currentTime = new Date(now);

  if (!Number.isFinite(currentTime.getTime())) {
    throw new TypeError("Reschedule cutoff comparison requires a valid current time.");
  }

  return !cutoff || cutoff.getTime() <= currentTime.getTime();
}

module.exports = {
  RESCHEDULE_CUTOFF_SECONDS,
  isRescheduleCutoffReached,
  rescheduleCutoffDate,
  rescheduleCutoffTimestamp
};
