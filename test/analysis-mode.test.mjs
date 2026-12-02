import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, rmSync } from 'node:fs';

process.env.SystemRoot = 'Z:\\dsh-approval-popup-missing';
process.env.DSH_HOME = 'E:\\DSH\\_approval_mode_home';
rmSync(process.env.DSH_HOME, { recursive: true, force: true });
mkdirSync(process.env.DSH_HOME, { recursive: true });

const { apply } = await import('../lib/index.js');

function install(llm) {
  let route;
  const listeners = [];
  const ctx = {
    webServer: { register(value) { route = value; return () => {}; } },
    get(name) { return name === 'llm' ? llm : undefined; },
    effect(fn) { return fn(); },
    on(event, listener) { listeners.push({ event, listener }); return () => {}; }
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

function approvalRequest(callId, command) {
  const session = {
    id: 'session-mode-test',
    title: 'Mode test',
    workspace: 'E:\\DSH',
    seq: 1,
    eventAt(seq) {
      if (seq !== 0) return undefined;
      return { type: 'tool/call', data: { callId, name: 'pwsh', arguments: { command } } };
    }
  };
  return {
    callId,
    toolName: 'pwsh',
    agent: { session, model: { current: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) } },
    reason: command
  };
}

const calls = [];
const llm = {
  async *stream(params) {
    calls.push(params);
    yield { type: 'text-delta', text: 'HIGH' };
  }
};
const host = install(llm);
const request = host.listeners.find((entry) => entry.event === 'approval/request').listener;

// analysisMode must survive a save/read round-trip. It is read back from disk by
// the runtime, not from the settings/set response.
const initial = await call(host.route, '/dsh-approval-popup/settings/get', {});
assert.equal(initial.value.settings.analysisMode, 'ast', 'default stays AST');
await call(host.route, '/dsh-approval-popup/settings/set', {
  settings: { ...initial.value.settings, analysisMode: 'agent' }
});
const reread = await call(host.route, '/dsh-approval-popup/settings/get', {});
assert.equal(reread.value.settings.analysisMode, 'agent', 'analysisMode is not lost on reload');

// In agent mode the model is consulted even when the AST already flagged the
// command, and its verdict is exposed to the dialog.
const controller = new AbortController();
const pending = request({
  ...approvalRequest('call-agent-mode', 'Remove-Item C:\\Windows\\System32\\drivers\\etc\\hosts -Force'),
  signal: controller.signal
});
await new Promise((resolve) => setTimeout(resolve, 400));
const poll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(poll.value.pending.highRisk, true);
assert.equal(poll.value.pending.agentChecked, true, 'agent review ran');
assert.equal(poll.value.pending.agentReason, 'HIGH');
assert.equal(calls.length, 1);
assert.equal(calls[0].provider, 'deepseek');
assert.equal(calls[0].maxTokens, 80);
await call(host.route, '/dsh-approval-popup/answer', {
  key: poll.value.pending.key,
  outcome: 'rejected',
  reason: 'not needed'
});
await pending;

// AST mode never pays the model round-trip.
await call(host.route, '/dsh-approval-popup/settings/set', {
  settings: { ...reread.value.settings, analysisMode: 'ast' }
});
const astController = new AbortController();
const astPending = request({
  ...approvalRequest('call-ast-mode', 'Remove-Item C:\\Windows\\System32\\drivers\\etc\\hosts -Force'),
  signal: astController.signal
});
await new Promise((resolve) => setTimeout(resolve, 200));
const astPoll = await call(host.route, '/dsh-approval-popup/poll', { visible: true });
assert.equal(astPoll.value.pending.agentChecked, false);
assert.equal(calls.length, 1, 'AST mode makes no model call');
await call(host.route, '/dsh-approval-popup/answer', {
  key: astPoll.value.pending.key,
  outcome: 'rejected'
});
await astPending;

rmSync(process.env.DSH_HOME, { recursive: true, force: true });
console.log('analysis mode test passed');
