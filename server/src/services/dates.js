const DAY_MS = 24 * 3600 * 1000;

/** The YYYY-MM-DD calendar date of `date` in an IANA time zone. */
function localDate(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Whole days from one YYYY-MM-DD to another (negative if `to` is earlier). */
function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

function isTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

module.exports = { DAY_MS, localDate, daysBetween, isTimeZone };
