const DEFAULT_RESCHEDULE_DEADLINE_HOUR = 23;
const LEGACY_RESCHEDULE_DEADLINE_HOUR = 21;
const SEASON_FOUR_GRAND_FINAL_DEADLINE_TIMESTAMP = 1790852400;

function brisbaneTimestamp(year, month, day, hour, minute = 0) {
  return Math.floor(Date.UTC(year, month - 1, day, hour - 10, minute) / 1000);
}

function brisbaneTimeParts(timestampSeconds) {
  const date = new Date(Number(timestampSeconds) * 1000);

  if (!Number.isFinite(date.getTime())) {
    return null;
  }

  const formatter = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    weekday: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23"
  });
  const parts = formatter.formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value;

  return {
    weekday: value("weekday"),
    year: Number(value("year")),
    month: Number(value("month")),
    day: Number(value("day")),
    hour: Number(value("hour")),
    minute: Number(value("minute"))
  };
}

function followingThursdayRescheduleDeadline(timestampSeconds) {
  const parts = brisbaneTimeParts(timestampSeconds);

  if (!parts) {
    return null;
  }

  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    parts.weekday
  );

  if (weekdayIndex < 0) {
    return null;
  }

  let daysUntilThursday = (4 - weekdayIndex + 7) % 7;

  if (daysUntilThursday === 0) {
    daysUntilThursday = 7;
  }

  return brisbaneTimestamp(
    parts.year,
    parts.month,
    parts.day + daysUntilThursday,
    DEFAULT_RESCHEDULE_DEADLINE_HOUR
  );
}

function isPersistedRescheduleDeadline(timestampSeconds) {
  const parts = brisbaneTimeParts(timestampSeconds);

  return Boolean(
    parts &&
    parts.weekday === "Thu" &&
    [LEGACY_RESCHEDULE_DEADLINE_HOUR, DEFAULT_RESCHEDULE_DEADLINE_HOUR].includes(parts.hour) &&
    parts.minute === 0
  );
}

function isSeasonFourGrandFinalRescheduleException(match) {
  return (
    String(match?.season_id || "").toLowerCase() === "s4" &&
    String(match?.stage_type || "").toLowerCase() === "grand_finals" &&
    Number(match?.round_number) === 1
  );
}

function rescheduleDeadlineForMatch(match) {
  if (isSeasonFourGrandFinalRescheduleException(match)) {
    return SEASON_FOUR_GRAND_FINAL_DEADLINE_TIMESTAMP;
  }

  if (isPersistedRescheduleDeadline(match?.reschedule_deadline_timestamp)) {
    return Number(match.reschedule_deadline_timestamp);
  }

  return match?.start_timestamp
    ? followingThursdayRescheduleDeadline(match.start_timestamp)
    : null;
}

module.exports = {
  DEFAULT_RESCHEDULE_DEADLINE_HOUR,
  SEASON_FOUR_GRAND_FINAL_DEADLINE_TIMESTAMP,
  followingThursdayRescheduleDeadline,
  isPersistedRescheduleDeadline,
  isSeasonFourGrandFinalRescheduleException,
  rescheduleDeadlineForMatch
};
