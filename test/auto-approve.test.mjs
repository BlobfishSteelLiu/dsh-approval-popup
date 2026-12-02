import assert from 'node:assert/strict';
import { shouldAutoApprove } from '../lib/index.js';

const base = {
  autoApprove: true,
  autoApproveReadOnly: true,
  autoApproveGit: true,
  autoApproveNavigation: true,
  analysisMode: 'ast'
};
const entry = (command, toolName = 'pwsh') => ({ highRisk: false, toolName, commandText: command });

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

console.log('auto-approve test passed');
