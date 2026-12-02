/**
 * Peak/off-peak pricing calendar.
 *
 * Peak windows are Beijing weekday 09:00-12:00 and 14:00-18:00. Weekends are
 * off-peak unless a makeup workday overrides them; statutory holidays are
 * off-peak unless a manual calendar says otherwise.
 */

const BUILTIN_SPANS = Object.freeze({
  2026: {
    off: [
      ['01-01', '01-03'],
      ['02-15', '02-23'],
      ['04-04', '04-06'],
      ['05-01', '05-05'],
      ['06-19', '06-21'],
      ['09-25', '09-27'],
      ['10-01', '10-07']
    ],
    work: ['01-04', '02-14', '02-28', '05-09', '09-20', '10-10']
  },
  2027: {
    off: [
      ['01-01', '01-03'],
      ['02-05', '02-13'],
      ['04-03', '04-05'],
      ['05-01', '05-05'],
      ['06-09', '06-09'],
      ['09-15', '09-15'],
      ['10-01', '10-07']
    ],
    work: ['01-31', '02-14', '05-08', '09-26', '10-09']
  }
});

function keyOf(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function expand(spans) {
  const off = new Set();
  const work = new Set();
  for (const [year, data] of Object.entries(BUILTIN_SPANS)) {
    for (const [from, to] of data.off) {
      const end = Date.UTC(Number(year), Number(to.slice(0, 2)) - 1, Number(to.slice(3)));
      for (let at = Date.UTC(Number(year), Number(from.slice(0, 2)) - 1, Number(from.slice(3))); at <= end; at += 86_400_000) {
        off.add(keyOf(new Date(at)));
      }
    }
    for (const day of data.work) work.add(`${year}-${day}`);
  }
  return { off, work };
}

const BUILTIN = expand();

function beijingDate(now) {
  return new Date(now.getTime() + 8 * 3_600_000);
}

function isWeekend(date) {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

/**
 * @param {Date} now
 * @param {'auto'|'peak'|'offpeak'} mode
 * @param {{daysOff?: Set<string>, makeupWorkdays?: Set<string>}} [manual]
 */
export function periodLabel(now = new Date(), mode = 'auto', manual = undefined) {
  if (mode === 'peak') return '高峰';
  if (mode === 'offpeak') return '低谷';
  const beijing = beijingDate(now);
  const key = keyOf(beijing);
  const manualOff = manual?.daysOff?.has(key) === true;
  const manualWork = manual?.makeupWorkdays?.has(key) === true;
  const builtinOff = BUILTIN.off.has(key);
  const builtinWork = BUILTIN.work.has(key);
  if (manualOff || (!manualWork && builtinOff)) return '低谷';
  if (manualWork || builtinWork) return peakAt(beijing) ? '高峰' : '低谷';
  if (isWeekend(beijing)) return '低谷';
  return peakAt(beijing) ? '高峰' : '低谷';
}

function peakAt(beijing) {
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes();
  return (minutes >= 540 && minutes < 720) || (minutes >= 840 && minutes < 1080);
}

export const PERIOD_RULE_UPDATED = '2026-11';
export { BUILTIN as BUILTIN_CALENDAR };
