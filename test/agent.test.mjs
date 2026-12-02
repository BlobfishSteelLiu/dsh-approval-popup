import assert from 'node:assert/strict';
import { analyzeWithAgent } from '../lib/agent-analyze.js';

const request = { agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } } };
const meta = { sessionId: 's', commandText: 'git push' };

const high = await analyzeWithAgent(
  {
    get: () => ({
      stream: () => ({
        async *[Symbol.asyncIterator]() {
          yield { type: 'text-delta', text: 'HIGH' };
        }
      })
    })
  },
  request,
  meta
);
assert.equal(high.highRisk, true);

const low = await analyzeWithAgent(
  {
    get: () => ({
      stream: () => ({
        async *[Symbol.asyncIterator]() {
          yield { type: 'text-delta', text: 'LOW' };
        }
      })
    })
  },
  request,
  meta
);
assert.equal(low.highRisk, false);

assert.equal(await analyzeWithAgent({ get: () => null }, request, meta), null);
assert.equal(await analyzeWithAgent({ get: () => ({ stream: () => ({ async *[Symbol.asyncIterator]() {} }) }) }, {}, meta), null);

console.log('agent analyzer test passed');
