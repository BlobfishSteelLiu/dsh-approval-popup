import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

process.env.SystemRoot = 'Z:\\dsh-approval-popup-missing';
process.env.DSH_HOME = 'E:\\DSH\\_approval_app_home';
const HOME = process.env.DSH_HOME;
rmSync(HOME, { recursive: true, force: true });
mkdirSync(HOME, { recursive: true });

const { apply } = await import('../lib/index.js');

function install() {
  let route;
  const listeners = [];
  const ctx = {
    webServer: { register(value) { route = value; return () => {}; } },
    get(name) {
      if (name === 'sessionTitle') {
        return { get: (session) => (session && session.currentTitle ? { title: session.currentTitle } : undefined) };
      }
      return undefined;
    },
    effect(fn) { return fn(); },
    on(event, listener, options) { listeners.push({ event, listener, options }); return () => {}; }
  };
  apply(ctx);
  return { route, listeners };
}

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const host = install();
const questionListener = host.listeners.find((entry) => entry.event === 'user-questions/request').listener;
const settingsPath = `${HOME}\\dsh-approval-popup\\settings.json`;
const floatingPath = `${HOME}\\dsh-approval-popup\\floating.json`;

writeFileSync(settingsPath, JSON.stringify({ enabled: true, outside: 'off', questionMode: 'bubble' }), 'utf8');

const steered = [];
let nextCalls = 0;
function appRequest(overrides = {}) {
  const controller = new AbortController();
  const agent = {
    session: { id: 'session-app-test', title: 'App test', workspace: 'E:\\DSH' },
    steer(message) { steered.push(message); }
  };
  const request = {
    questions: [{
      id: 'cua-app-access',
      question: 'Allow computer use to control Notepad?',
      detail: 'English detail',
      options: [
        { label: 'Allow for this session' },
        { label: 'Deny' },
        { label: 'Always allow' },
        { label: 'Always deny' }
      ],
      intent: {
        kind: 'approval',
        approve: 'Allow for this session',
        reject: 'Deny',
        remember: { approve: 'Always allow', reject: 'Always deny' },
        subject: { name: 'Notepad' },
        display: {
          question: { en: 'Allow computer use to control Notepad?', zh: '允许操作记事本吗？' },
          detail: { en: 'Once allowed, the agent can view and operate this app.', zh: '允许后可查看并操作此应用。' },
          approve: { en: 'Allow for this session', zh: '本会话允许' }
        }
      }
    }],
    agent,
    signal: controller.signal,
    ...overrides
  };
  const next = () => { nextCalls += 1; return Promise.resolve({ answers: [{ id: 'cua-app-access', selected: ['Deny'] }] }); };
  return { request, controller, next, agent };
}

// 1. An approval-intent question is taken over: next() is not called, the poll
//    exposes an app card (normal styling, no command), and allow returns the
//    exact approve label DSH offered.
{
  const a = appRequest();
  const answer = questionListener(a.request, a.next);
  assert.equal(typeof answer.then, 'function');
  assert.equal(nextCalls, 0);
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(poll.value.pending.kind, 'app');
  assert.equal(poll.value.pending.highRisk, false, 'app requests keep the normal dialog style');
  assert.equal(poll.value.pending.appName, 'Notepad');
  assert.equal(poll.value.pending.command, '', 'app cards never expose a raw command');
  assert.equal(poll.value.pending.appRemember, true);
  assert.equal(poll.value.pending.toolName.length > 0, true);
  await sleep(240);
  const floating = JSON.parse(readFileSync(floatingPath, 'utf8'));
  assert.deepEqual(floating.alert, { kind: 'app', highRisk: true }, 'app request flashes red');
  const answered = await call(host.route, '/dsh-approval-popup/answer', { key: poll.value.pending.key, outcome: 'allowed-once' });
  assert.equal(answered.status, 200);
  const result = await answer;
  assert.deepEqual(result, { answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }] });
  assert.equal(steered.length, 0);
  await sleep(240);
  const cleared = JSON.parse(readFileSync(floatingPath, 'utf8'));
  assert.equal(cleared.alert, null, 'alert clears after the request is answered');
}

// 1b. A request that arrives before the generated session title is known must
// switch from the raw session id to the real title once the title event lands.
{
  const session = { id: 'session-title-test', workspace: 'E:\\DSH', seq: 0 };
  const controller = new AbortController();
  const agent = { session, steer() {} };
  const a = appRequest({ agent, signal: controller.signal });
  const answer = questionListener(a.request, () => Promise.resolve({}));
  let poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(poll.value.pending.title, 'session-title-test', 'no title yet: falls back to the id');
  session.currentTitle = '整理下载目录';
  const sessionListener = host.listeners.find((entry) => entry.event === 'session/event').listener;
  sessionListener(session, { type: 'turn/start', data: { turn: 1 } });
  poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(poll.value.pending.title, '整理下载目录', 'the pending dialog picks up the resolved title');
  await call(host.route, '/dsh-approval-popup/answer', { key: poll.value.pending.key, outcome: 'rejected' });
  await answer;
}

// 2. Remember + rejection reason: "Always deny" is the selected label, and the
//    reason travels as a user-role interjection instead of custom answer text.
{
  const a = appRequest();
  const answer = questionListener(a.request, a.next);
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  const rejected = await call(host.route, '/dsh-approval-popup/answer', {
    key: poll.value.pending.key,
    outcome: 'rejected',
    reason: '不要动我的文档',
    remember: true
  });
  assert.equal(rejected.status, 200);
  const result = await answer;
  assert.deepEqual(result, { answers: [{ id: 'cua-app-access', selected: ['Always deny'] }] });
  assert.equal(steered.length, 1);
  assert.equal(steered[0].role, 'user');
  assert.equal(steered[0].content[0].text, '用户拒绝了本次操作，理由：不要动我的文档');
}

// 3. Without remember the plain reject label is returned.
{
  const a = appRequest();
  const answer = questionListener(a.request, a.next);
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  await call(host.route, '/dsh-approval-popup/answer', { key: poll.value.pending.key, outcome: 'rejected' });
  const result = await answer;
  assert.deepEqual(result, { answers: [{ id: 'cua-app-access', selected: ['Deny'] }] });
}

// 4. A system-input approval question (same approval intent, no remember) works.
{
  const controller = new AbortController();
  const request = {
    questions: [{
      id: 'cua-system-input',
      question: 'Allow controlling the system mouse and keyboard?',
      detail: 'System input detail',
      options: [{ label: 'Allow for this session' }, { label: 'Deny' }],
      intent: { kind: 'approval', approve: 'Allow for this session', reject: 'Deny', display: { question: { en: 'q' }, detail: { en: 'd' } } }
    }],
    agent: { session: { id: 'session-app-test', title: 'App test' }, steer() {} },
    signal: controller.signal
  };
  const answer = questionListener(request, () => Promise.resolve({}));
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(poll.value.pending.kind, 'app');
  assert.equal(poll.value.pending.appRemember, false);
  await call(host.route, '/dsh-approval-popup/answer', { key: poll.value.pending.key, outcome: 'allowed-once' });
  assert.deepEqual(await answer, { answers: [{ id: 'cua-system-input', selected: ['Allow for this session'] }] });
}

// 5. Abort settles the question with a reject label instead of leaving it hanging.
{
  const a = appRequest();
  const answer = questionListener(a.request, a.next);
  a.controller.abort();
  const result = await answer;
  assert.deepEqual(result, { answers: [{ id: 'cua-app-access', selected: ['Deny'] }] });
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(poll.value.pending, null);
}

// 6. Turning the module off delegates to the next answerer (DSH's own card).
{
  writeFileSync(settingsPath, JSON.stringify({ enabled: true, appApprovalEnabled: false }), 'utf8');
  const a = appRequest();
  const answer = questionListener(a.request, a.next);
  assert.equal(nextCalls, 1);
  await answer;
  assert.equal(nextCalls, 1);
  writeFileSync(settingsPath, JSON.stringify({ enabled: true, outside: 'off' }), 'utf8');
}

// 7. Ordinary questions are tracked for the overlay alert and cleared when answered.
{
  let resolveNext;
  const next = () => new Promise((resolve) => { resolveNext = resolve; });
  const pending = questionListener({ questions: [{ id: 'q1', question: 'Pick one', options: [{ label: 'A' }] }] }, next);
  await sleep(240);
  let floating = JSON.parse(readFileSync(floatingPath, 'utf8'));
  assert.deepEqual(floating.alert, { kind: 'question', highRisk: false }, 'question pulses in the accent colour');
  assert.equal(floating.labels.previewApp.length > 0, true);
  resolveNext({ answers: [{ id: 'q1', selected: ['A'] }] });
  await pending;
  await sleep(240);
  floating = JSON.parse(readFileSync(floatingPath, 'utf8'));
  assert.equal(floating.alert, null);
}

// 8. Normal high-risk escalation alerts red; a normal one uses the accent.
{
  const normalController = new AbortController();
  const session = {
    id: 'session-alert-test', title: 'Alert test', workspace: 'E:\\DSH', seq: 1,
    eventAt(seq) { return seq === 0 ? { type: 'tool/call', data: { callId: 'c1', name: 'pwsh', arguments: { command: 'Get-ChildItem' } } } : undefined; }
  };
  const approvalListener = host.listeners.find((entry) => entry.event === 'approval/request').listener;
  const pending = approvalListener({
    callId: 'c1', toolName: 'pwsh', reason: 'Get-ChildItem',
    agent: { session }, signal: normalController.signal
  });
  await sleep(240);
  let floating = JSON.parse(readFileSync(floatingPath, 'utf8'));
  assert.deepEqual(floating.alert, { kind: 'approval', highRisk: true }, 'unknown verdict fails closed to high risk');
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  await call(host.route, '/dsh-approval-popup/answer', { key: poll.value.pending.key, outcome: 'rejected' });
  await pending;
  await sleep(240);
  floating = JSON.parse(readFileSync(floatingPath, 'utf8'));
  assert.equal(floating.alert, null);
}

// 9. Preview for the app card exists and mirrors the outside strategy.
{
  writeFileSync(settingsPath, JSON.stringify({ enabled: true, outside: 'off' }), 'utf8');
  const preview = await call(host.route, '/dsh-approval-popup/preview', { kind: 'app' });
  assert.equal(preview.status, 200);
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(poll.value.pending.kind, 'app');
  assert.equal(poll.value.pending.preview, true);
  assert.equal(poll.value.pending.highRisk, false);
  await call(host.route, '/dsh-approval-popup/answer', { key: poll.value.pending.key, outcome: 'rejected' });
  const after = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(after.value.pending, null);
}

// 10. Settings expose the app module and the new process category.
{
  const got = await call(host.route, '/dsh-approval-popup/settings/get', {});
  assert.equal(got.value.settings.appApprovalEnabled, true);
  assert.equal(got.value.settings.appApprovalRemember, true);
  assert.equal(got.value.settings.process, true);
  assert.equal(got.value.settings.appSoundEnabled, true);
  assert.equal(got.value.settings.appSound, 'rise');
  assert.equal(got.value.settings.appSoundVolume, 50);
  assert.equal(got.value.settings.appAccent, 'theme');
  assert.equal(got.value.settings.appTheme, 'follow');
  const saved = await call(host.route, '/dsh-approval-popup/settings/set', {
    settings: {
      ...got.value.settings,
      appApprovalEnabled: false,
      process: false,
      appAccent: 'emerald',
      appTheme: 'dark',
      appSound: 'low',
      appSoundVolume: '35',
      appSoundEnabled: false
    }
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.value.settings.appApprovalEnabled, false);
  assert.equal(saved.value.settings.process, false);
  assert.equal(saved.value.settings.appAccent, 'emerald');
  assert.equal(saved.value.settings.appTheme, 'dark');
  assert.equal(saved.value.settings.appSound, 'low');
  assert.equal(saved.value.settings.appSoundVolume, 35);
  assert.equal(saved.value.settings.appSoundEnabled, false);
  const again = await call(host.route, '/dsh-approval-popup/settings/get', {});
  assert.equal(again.value.settings.appApprovalEnabled, false);
  assert.equal(again.value.settings.process, false);
  assert.equal(again.value.settings.appAccent, 'emerald');
  assert.equal(again.value.settings.appTheme, 'dark');
  assert.equal(again.value.settings.appSound, 'low');
}

// 11. App approvals use their own accent and light/dark settings, not the
//     escalation theme. Invalid values fall back safely.
{
  writeFileSync(
    settingsPath,
    JSON.stringify({
      enabled: true,
      outside: 'off',
      accent: 'skyBlue',
      theme: 'light',
      appAccent: 'emerald',
      appTheme: 'dark',
      appApprovalEnabled: true
    }),
    'utf8'
  );
  const a = appRequest();
  const answer = questionListener(a.request, a.next);
  const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(poll.value.pending.accent.hex, '#059669', 'app accent overrides the escalation accent');
  assert.equal(poll.value.pending.theme, 'dark', 'app theme overrides the escalation theme');
  assert.equal(poll.value.pending.highRisk, false);
  await call(host.route, '/dsh-approval-popup/answer', { key: poll.value.pending.key, outcome: 'rejected' });
  await answer;

  const preview = await call(host.route, '/dsh-approval-popup/preview', { kind: 'app' });
  assert.equal(preview.status, 200);
  const previewPoll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(previewPoll.value.pending.accent.hex, '#059669');
  assert.equal(previewPoll.value.pending.theme, 'dark');
  await call(host.route, '/dsh-approval-popup/answer', { key: previewPoll.value.pending.key, outcome: 'rejected' });

  writeFileSync(
    settingsPath,
    JSON.stringify({
      enabled: true,
      outside: 'off',
      accent: 'skyBlue',
      theme: 'light',
      appAccent: 'theme',
      appTheme: 'follow',
      appApprovalEnabled: true
    }),
    'utf8'
  );
  const b = appRequest();
  const answerB = questionListener(b.request, b.next);
  const pollB = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
  assert.equal(pollB.value.pending.accent.hex, '#0EA5E9', 'theme mode follows the escalation accent');
  assert.equal(pollB.value.pending.theme, 'light', 'follow mode uses the escalation theme');
  await call(host.route, '/dsh-approval-popup/answer', { key: pollB.value.pending.key, outcome: 'rejected' });
  await answerB;
}

rmSync(HOME, { recursive: true, force: true });
console.log('app approval test passed');
