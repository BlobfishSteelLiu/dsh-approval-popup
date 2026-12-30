import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

process.env.DSH_HOME = 'E:\\DSH\\_approval_overlay_pid_home';
rmSync(process.env.DSH_HOME, { recursive: true, force: true });
mkdirSync(`${process.env.DSH_HOME}\\dsh-approval-popup`, { recursive: true });
const { overlayPidAlive } = await import('../lib/index.js');
const file = `${process.env.DSH_HOME}\\dsh-approval-popup\\overlay.pid`;

// Missing file: no overlay.
assert.equal(overlayPidAlive(), false);

// Old format (pid only) cannot prove the process is still our overlay.
writeFileSync(file, `${process.pid}`, 'utf8');
assert.equal(overlayPidAlive(), false, 'a bare stale pid must not block spawning');

// Fresh heartbeat + existing pid: alive.
writeFileSync(file, `${process.pid}\n${Date.now()}`, 'utf8');
assert.equal(overlayPidAlive(), true);

// Fresh-looking file, but the heartbeat is stale (crashed/closed overlay):
// must be treated as dead so the host can spawn a replacement.
writeFileSync(file, `${process.pid}\n${Date.now() - 60_000}`, 'utf8');
assert.equal(overlayPidAlive(), false, 'a stale heartbeat means the overlay is gone');

// Fresh heartbeat but the recorded pid no longer exists.
writeFileSync(file, `999999999\n${Date.now()}`, 'utf8');
assert.equal(overlayPidAlive(), false);

// Garbage content.
writeFileSync(file, 'not-a-pid\nnot-a-time', 'utf8');
assert.equal(overlayPidAlive(), false);

rmSync(process.env.DSH_HOME, { recursive: true, force: true });
console.log('overlay pid heartbeat test passed');
