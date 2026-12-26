import assert from 'node:assert/strict';
import { shouldAutoApprove } from '../lib/index.js';

const base = {
  autoApprove: true,
  autoApproveReadOnly: true,
  autoApproveGit: true,
  autoApproveNavigation: true,
  analysisMode: 'ast'
};
// `verdict: 'safe'` is what the AST analyzer returns for a read-only command;
// without it (unknown verdict) the request must always go to a human.
const entry = (command, toolName = 'pwsh') => ({ highRisk: false, verdict: 'safe', toolName, commandText: command });

assert.equal(shouldAutoApprove(entry('ls'), base), true);
assert.equal(shouldAutoApprove(entry('Get-ChildItem'), base), true);
assert.equal(shouldAutoApprove(entry('git status'), base), true);
assert.equal(shouldAutoApprove(entry('ls', 'bash'), base), true);
assert.equal(shouldAutoApprove(entry('pwd'), base), true);
assert.equal(shouldAutoApprove(entry('pwd'), { ...base, autoApproveNavigation: false }), false);
assert.equal(shouldAutoApprove(entry('ls'), { ...base, autoApprove: false }), false);
assert.equal(shouldAutoApprove(entry('ls'), { ...base, analysisMode: 'both' }), false);
assert.equal(shouldAutoApprove(entry('Get-ChildItem -Recurse'), base), false);
assert.equal(shouldAutoApprove(entry('Get-Content C:\\Windows\\win.ini'), base), false);
assert.equal(shouldAutoApprove(entry('Get-Content "$env:USERPROFILE\\secret"'), base), false);
assert.equal(shouldAutoApprove(entry('Get-Content \\\\server\\share\\x'), base), false);
assert.equal(shouldAutoApprove(entry('ls | more'), base), false);
assert.equal(shouldAutoApprove(entry('git push'), base), false);
assert.equal(shouldAutoApprove(entry('rm -rf x'), base), false);
assert.equal(shouldAutoApprove({ ...entry('ls'), highRisk: true }, base), false);
assert.equal(shouldAutoApprove({ ...entry('ls'), verdict: 'unknown' }, base), false);
assert.equal(shouldAutoApprove({ highRisk: false, toolName: 'pwsh', commandText: 'ls' }, base), false);
assert.equal(shouldAutoApprove({ ...entry('ls'), verdict: 'high' }, base), false);

console.log('auto-approve test passed');
