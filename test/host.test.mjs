import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

process.env.SystemRoot = 'Z:\\dsh-approval-popup-missing';
process.env.DSH_HOME = 'E:\\DSH\\_approval_test_home';
rmSync(process.env.DSH_HOME, { recursive: true, force: true });
const { apply, name, inject } = await import('../lib/index.js');

assert.equal(name, 'dsh-approval-popup');
assert.deepEqual([...inject], ['webServer']);

function install(connection) {
  let route;
  const listeners = [];
  const ctx = {
    webServer: { register(value) { route = value; return () => {}; } },
    get(name) { return name === 'connection' ? connection : undefined; },
    effect(fn) { return fn(); },
    on(event, listener, options) { listeners.push({ event, listener, options }); return () => {}; }
  };
  apply(ctx);
  return { route, listeners };
}

const native = install();
assert.ok(native.route, 'bridge route registered');
assert.equal(native.route.path, '/dsh-approval-popup');
assert.equal(native.route.kind, 'prefix');
assert.equal(native.route.handler.length >= 2, true);
assert.deepEqual(
  native.listeners.map((listener) => listener.event),
  ['approval/request', 'tools/pre-execute', 'user-questions/request', 'session/event']
);
assert.equal(
  native.listeners.slice(0, 3).every((listener) => listener.options?.prepend === true),
  true
);

function call(route, url, body) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = 'POST';
    req.url = url;
    req.socket = { remoteAddress: '127.0.0.1' };
    req.destroy = () => {};
    const res = {
      status: 0,
      value: undefined,
      writeHead(status) { this.status = status; },
      end(value) { this.value = JSON.parse(value); resolve(this); }
    };
    route.handler(req, res);
    req.emit('data', Buffer.from(JSON.stringify(body)));
    req.emit('end');
  });
}

const settings = await call(native.route, '/dsh-approval-popup/settings/get', {});
assert.equal(settings.status, 200);
assert.equal(settings.value.ok, true);
assert.equal(settings.value.settings.enabled, true);
assert.equal(settings.value.settings.delete, true);
assert.equal(settings.value.settings.accent, 'deepBlue');
assert.equal(settings.value.settings.outside, 'notification');
assert.equal(settings.value.settings.questionMode, 'bubble');
assert.equal(settings.value.settings.theme, 'system');
assert.equal(settings.value.settings.floatingEnabled, true);

const preview = await call(native.route, '/dsh-approval-popup/preview', { kind: 'normal' });
assert.equal(preview.status, 200);
const previewPoll = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(previewPoll.value.pending.preview, true);
const previewAnswer = await call(native.route, '/dsh-approval-popup/answer', {
  key: previewPoll.value.pending.key,
  outcome: 'rejected'
});
assert.equal(previewAnswer.status, 200);
const previewClosed = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(previewClosed.value.pending, null);

const denied = install({ requestRejection() { return 403; } });
const deniedResponse = await call(denied.route, '/dsh-approval-popup/settings/get', {});
assert.equal(deniedResponse.status, 403);

const unauthenticated = install({ requestRejection() { return 401; } });
const unauthenticatedResponse = await call(unauthenticated.route, '/dsh-approval-popup/settings/get', {});
assert.equal(unauthenticatedResponse.status, 401);

const testHome = 'E:\\DSH\\_approval_test_home';
const logPath = `${testHome}\\dsh-approval-popup\\approvals.log`;
rmSync(testHome, { recursive: true, force: true });

function approvalRequest(callId, toolName, command) {
  const session = {
    id: 'session-log-test',
    title: 'Log test',
    workspace: 'E:\\DSH',
    seq: 1,
    eventAt(seq) {
      if (seq !== 0) return undefined;
      return { type: 'tool/call', data: { callId, name: toolName, arguments: { command } } };
    }
  };
  return { callId, toolName, agent: { session }, reason: command };
}

const listener = native.listeners[0].listener;

const bashController = new AbortController();
const bashPending = listener({ ...approvalRequest('call-log-bash', 'bash', 'robocopy src dst /MIR'), signal: bashController.signal });
bashController.abort();
await bashPending;

const pwshController = new AbortController();
const pwshPending = listener({ ...approvalRequest('call-log-pwsh', 'pwsh', 'Write-Output test'), signal: pwshController.signal });
pwshController.abort();
await pwshPending;

const lines = readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
assert.equal(lines.length, 2);
assert.deepEqual(
  lines.map((line) => [line.sessionId, line.callId, line.tool, line.level]),
  [
    ['session-log-test', 'call-log-bash', 'bash', 'high-risk'],
    ['session-log-test', 'call-log-pwsh', 'pwsh', 'high-risk']
  ]
);
writeFileSync(
  `${testHome}\\dsh-approval-popup\\settings.json`,
  JSON.stringify({ enabled: true, autoApprove: false, analysisMode: 'ast' }),
  'utf8'
);
let steered = null;
let injected = null;
const reasonRequest = approvalRequest('call-reason', 'bash', 'ls');
reasonRequest.agent.steer = (message) => { steered = message; };
reasonRequest.agent.inject = (message) => { injected = message; };
const reasonPromise = listener(reasonRequest);
const reasonPoll = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
const reasonAnswer = await call(native.route, '/dsh-approval-popup/answer', {
  key: reasonPoll.value.pending.key,
  outcome: 'rejected',
  reason: 'wrong folder'
});
assert.equal(reasonAnswer.status, 200);
assert.equal(await reasonPromise, 'rejected');
// The rejection reason is an interjection: a real user-role message object.
// A bare string here corrupts the inbox projection and breaks session reload.
assert.equal(typeof steered, 'object');
assert.equal(steered.role, 'user');
assert.equal(typeof steered.id, 'string');
assert.deepEqual(steered.content, [{ type: 'text', text: '用户拒绝了本次操作，理由：wrong folder' }]);
assert.equal(steered.source.kind, 'user');
assert.equal(injected, null, 'inject is only a fallback when steer is absent');

writeFileSync(
  `${testHome}\\dsh-approval-popup\\settings.json`,
  JSON.stringify({ enabled: true, autoApprove: true, autoApproveReadOnly: true, autoApproveGit: true, analysisMode: 'ast' }),
  'utf8'
);
// The fake SystemRoot above makes the PowerShell analyzer unavailable. The
// fail-safe answer is "unknown", which is high risk and never auto-approved:
// even the auto-approve whitelist must not bypass an uncertain verdict.
const autoController = new AbortController();
const autoPromise = listener({ ...approvalRequest('call-auto', 'bash', 'ls'), signal: autoController.signal });
const autoPoll = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(autoPoll.value.pending.highRisk, true);
autoController.abort();
await autoPromise;
const autoLines = readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
assert.equal(autoLines.at(-1).level, 'high-risk');
assert.equal(autoLines.at(-1).channel, 'ast');

// Preview mirrors the configured surfaces: the question reminder reports when it
// is switched off instead of silently showing nothing.
writeFileSync(
  `${testHome}\\dsh-approval-popup\\settings.json`,
  JSON.stringify({ enabled: true, questionMode: 'off', outside: 'off' }),
  'utf8'
);
const questionOff = await call(native.route, '/dsh-approval-popup/preview', { kind: 'question' });
assert.equal(questionOff.value.ok, true);
assert.equal(questionOff.value.skipped, 'questionOff');
writeFileSync(
  `${testHome}\\dsh-approval-popup\\settings.json`,
  JSON.stringify({ enabled: true, questionMode: 'bubble', outside: 'off' }),
  'utf8'
);
const questionPreview = await call(native.route, '/dsh-approval-popup/preview', { kind: 'question' });
assert.equal(questionPreview.status, 200);
assert.equal(questionPreview.value.skipped, null);
const previewPollAfterQuestion = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(previewPollAfterQuestion.value.pending, null, 'question preview has no in-app card');
// The bubble is a preview too, so it blocks another preview while it lives.
const blockedQuestion = await call(native.route, '/dsh-approval-popup/preview', { kind: 'normal' });
assert.equal(blockedQuestion.status, 409);
await new Promise((resolve) => setTimeout(resolve, 100));

// An approval preview still renders in-app and carries the raw command.
writeFileSync(
  `${testHome}\\dsh-approval-popup\\settings.json`,
  JSON.stringify({ enabled: true, outside: 'off', theme: 'dark' }),
  'utf8'
);
const approvalPreview = await call(native.route, '/dsh-approval-popup/preview', { kind: 'highRisk' });
assert.equal(approvalPreview.value.skipped, null);
// Only one preview may exist at a time.
const secondPreview = await call(native.route, '/dsh-approval-popup/preview', { kind: 'normal' });
assert.equal(secondPreview.status, 409);
assert.equal(secondPreview.value.busy, true);
const approvalPoll = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(approvalPoll.value.pending.preview, true);
assert.equal(approvalPoll.value.pending.highRisk, true);
assert.equal(approvalPoll.value.pending.theme, 'dark');
assert.ok(String(approvalPoll.value.pending.command).length > 0);
const closed = await call(native.route, '/dsh-approval-popup/answer', {
  key: approvalPoll.value.pending.key,
  outcome: 'rejected'
});
assert.equal(closed.status, 200);
const afterClose = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(afterClose.value.pending, null, 'closing the preview clears every surface');
const reopened = await call(native.route, '/dsh-approval-popup/preview', { kind: 'normal' });
assert.equal(reopened.status, 200, 'a new preview is allowed after the previous one closed');
await call(native.route, '/dsh-approval-popup/answer', {
  key: (await call(native.route, '/dsh-approval-popup/poll', { visible: true })).value.pending.key,
  outcome: 'rejected'
});

// The floating overlay drives the host through a numbered command file. The
// sequence is wall-clock based so a leftover file from a previous session can be
// recognised and ignored.
let commandSeq = Date.now();
function overlayCommand(seq, action, kind) {
  writeFileSync(
    `${testHome}\\dsh-approval-popup\\overlay-command.json`,
    JSON.stringify({ seq, action, ...(kind ? { kind } : {}) }),
    'utf8'
  );
}

// A stale command (older than this host) must not run at startup.
overlayCommand(1, 'close');
await call(native.route, '/dsh-approval-popup/poll', { visible: true });
const afterStale = await call(native.route, '/dsh-approval-popup/settings/get', {});
assert.equal(afterStale.value.settings.floatingEnabled, true, 'stale command ignored');

overlayCommand(++commandSeq, 'settings');
const settingsPoll = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(settingsPoll.value.openSettings, commandSeq, 'overlay can ask for the approval settings');

overlayCommand(++commandSeq, 'preview', 'normal');
const overlayPreview = await call(native.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(overlayPreview.value.pending.preview, true, 'overlay menu can start a preview');
await call(native.route, '/dsh-approval-popup/answer', {
  key: overlayPreview.value.pending.key,
  outcome: 'rejected'
});

overlayCommand(++commandSeq, 'close');
await call(native.route, '/dsh-approval-popup/poll', { visible: true });
const afterOverlayClose = await call(native.route, '/dsh-approval-popup/settings/get', {});
assert.equal(afterOverlayClose.value.settings.floatingEnabled, false, 'menu close persists in settings');

rmSync(testHome, { recursive: true, force: true });

console.log('host approval owner test passed');
