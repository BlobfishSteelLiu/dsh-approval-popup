import assert from 'node:assert/strict';
import { parseHolidayFile, formatHolidayFile, recordsToCalendar } from '../lib/holiday-file.js';

const valid = `# demo
!calendar 1
!updated 2026-12-01
!timezone Asia/Shanghai
off  2027-01-01..2027-01-03  元旦
work 2027-02-13              补班
off  2027-02-06..2027-02-12  春节
`;
const parsed = parseHolidayFile(valid);
assert.equal(parsed.errors.length, 0);
assert.equal(parsed.records.length, 11);
const calendar = recordsToCalendar(parsed.records);
assert.equal(calendar.daysOff.has('2027-01-02'), true);
assert.equal(calendar.makeupWorkdays.has('2027-02-13'), true);
const roundtrip = parseHolidayFile(formatHolidayFile(parsed.records, { updated: '2026-12-01' }));
assert.equal(roundtrip.errors.length, 0);
assert.equal(roundtrip.records.length, parsed.records.length);

assert.equal(parseHolidayFile('off 2027-01-01').errors.some((e) => e.code === 'E01'), true);
assert.equal(parseHolidayFile('!calendar 1\noff 2027-13-01').errors.some((e) => e.code === 'E02'), true);
assert.equal(parseHolidayFile('!calendar 1\noff 2027-02-02..2027-02-01').errors.some((e) => e.code === 'E04'), true);
assert.equal(parseHolidayFile('!calendar 1\nfoo 2027-01-01').errors.some((e) => e.code === 'E05'), true);
assert.equal(parseHolidayFile('!calendar 1\noff 2027-01-01\nwork 2027-01-01').errors.some((e) => e.code === 'E03'), true);
assert.equal(parseHolidayFile('!calendar 1').warnings.some((w) => w.code === 'W01'), true);

console.log('holiday-file test passed');
