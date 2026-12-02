import assert from 'node:assert/strict';
import { periodLabel } from '../lib/period.js';

const at = (iso, mode = 'auto', manual) => periodLabel(new Date(iso), mode, manual);

assert.equal(at('2026-11-30T10:00:00+08:00'), '高峰');
assert.equal(at('2026-11-30T13:00:00+08:00'), '低谷');
assert.equal(at('2026-11-28T10:00:00+08:00'), '低谷', 'Saturday');
assert.equal(at('2026-10-01T10:00:00+08:00'), '低谷', 'statutory holiday');
assert.equal(at('2026-01-04T10:00:00+08:00'), '高峰', 'makeup workday');
assert.equal(at('2027-02-08T10:00:00+08:00'), '低谷', '2027 spring festival');

const manualOff = { daysOff: new Set(['2026-11-30']), makeupWorkdays: new Set() };
assert.equal(at('2026-11-30T10:00:00+08:00', 'auto', manualOff), '低谷');

const manualWork = { daysOff: new Set(), makeupWorkdays: new Set(['2026-11-28']) };
assert.equal(at('2026-11-28T10:00:00+08:00', 'auto', manualWork), '高峰');

assert.equal(at('2026-11-30T13:00:00+08:00', 'peak'), '高峰');
assert.equal(at('2026-11-30T10:00:00+08:00', 'offpeak'), '低谷');

console.log('period test passed');
