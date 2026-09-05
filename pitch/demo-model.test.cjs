const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'demo-model.js'), 'utf8');
const context = { module: { exports: {} } };
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'demo-model.js' });
const { createState, transition } = context.module.exports;

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function step(state, action) {
  const outcome = transition(state, action);
  assert.equal(outcome.error, null);
  return outcome.state;
}

function pledge(state, options = {}) {
  return step(state, {
    type: 'PLEDGE_AGENT',
    agent: options.agent ?? 'Codex',
    minutes: options.minutes ?? 45,
    device: options.device,
    maxTokens: options.maxTokens,
  });
}

test('exposes deterministic initial state in browser and a simulated module context', () => {
  assert.equal(context.MultiplayerDemo, context.module.exports);
  assert.deepEqual(plain(createState()), {
    project: { id: 'aster', name: 'Project Aster', visibility: 'Private' },
    task: {
      id: 'AST-42',
      title: 'Add multilingual support to the customer portal',
      revision: 1,
      status: 'open',
    },
    pledge: null,
    runner: { online: true },
    events: [],
    result: null,
    _demo: { nextEventId: 1 },
  });
});

test('accepting online auto-starts once and yields an illustrative reviewed result', () => {
  let state = pledge(createState(), { agent: 'Codex', device: 'personal', maxTokens: 50000 });
  state = step(state, { type: 'ACCEPT' });
  assert.equal(state.task.status, 'running');
  assert.equal(state.events.filter((event) => event.kind === 'run').length, 1);
  state = step(state, { type: 'COMPLETE' });
  assert.deepEqual(plain(state.result), {
    title: 'Multilingual customer portal',
    files: 3,
    checks: 12,
    tokensUsed: 42000,
    minutesUsed: 12,
    status: 'awaiting_review',
  });
  state = step(state, { type: 'APPROVE' });
  assert.equal(state.result.status, 'accepted');
  assert.ok(state.events.every((event) => event.label.startsWith('Demo')));
});

test('queues an offline runner and auto-starts exactly once after reconnect', () => {
  assert.ok(transition(createState(), { type: 'SET_RUNNER_ONLINE', online: 'yes' }).error);
  let state = step(createState(), { type: 'SET_RUNNER_ONLINE', online: false });
  state = pledge(state, { agent: 'Claude Code', device: 'team' });
  state = step(state, { type: 'ACCEPT' });
  assert.equal(state.task.status, 'queued');
  assert.equal(state.events.filter((event) => event.kind === 'run').length, 0);
  state = step(state, { type: 'SET_RUNNER_ONLINE', online: true });
  assert.equal(state.task.status, 'running');
  assert.equal(state.events.filter((event) => event.kind === 'run').length, 1);
  state = step(state, { type: 'SET_RUNNER_ONLINE', online: true });
  assert.equal(state.events.filter((event) => event.kind === 'run').length, 1);
});

test('supports personal, team, and hosted devices and defaults to personal', () => {
  assert.equal(pledge(createState()).pledge.device, 'personal');
  assert.equal(pledge(createState(), { device: 'team' }).pledge.device, 'team');
  assert.equal(pledge(createState(), { device: 'hosted' }).pledge.device, 'hosted');
  assert.ok(
    transition(createState(), {
      type: 'PLEDGE_AGENT',
      agent: 'Codex',
      minutes: 30,
      device: 'cloud',
    }).error,
  );
  assert.ok(
    transition(createState(), {
      type: 'PLEDGE_AGENT',
      agent: 'Other',
      minutes: 30,
      device: 'personal',
    }).error,
  );
});

test('validates maxTokens and minutes as bounded positive safe integers', () => {
  for (const maxTokens of [0, -1, 1.5, NaN, Infinity, 1000000000001, Number.MAX_SAFE_INTEGER]) {
    assert.ok(
      transition(createState(), {
        type: 'PLEDGE_AGENT',
        agent: 'Codex',
        minutes: 30,
        maxTokens,
      }).error,
    );
  }
  for (const minutes of [0, -1, 1.5, 121, NaN]) {
    assert.ok(transition(createState(), { type: 'PLEDGE_AGENT', agent: 'Codex', minutes }).error);
  }
  assert.equal(pledge(createState()).pledge.maxTokens, 1000000);
});

test('withdrawal before reconnect prevents queued execution', () => {
  let state = step(createState(), { type: 'SET_RUNNER_ONLINE', online: false });
  state = pledge(state);
  state = step(state, { type: 'ACCEPT' });
  state = step(state, { type: 'WITHDRAW' });
  state = step(state, { type: 'SET_RUNNER_ONLINE', online: true });
  assert.equal(state.task.status, 'open');
  assert.equal(state.pledge, null);
  assert.equal(state.events.filter((event) => event.kind === 'run').length, 0);
});

test('revision before reconnect clears queued authority and prevents stale execution', () => {
  let state = step(createState(), { type: 'SET_RUNNER_ONLINE', online: false });
  state = pledge(state);
  const oldPledge = state.pledge;
  state = step(state, { type: 'ACCEPT' });
  state = step(state, { type: 'REVISE_TASK' });
  state = step(state, { type: 'SET_RUNNER_ONLINE', online: true });
  assert.equal(state.task.revision, 2);
  assert.equal(state.task.status, 'open');
  assert.equal(state.pledge, null);

  const stale = { ...state, task: { ...state.task, status: 'pledged' }, pledge: oldPledge };
  assert.match(transition(stale, { type: 'ACCEPT' }).error, /stale/);

  let queued = step(createState(), { type: 'SET_RUNNER_ONLINE', online: false });
  queued = pledge(queued);
  queued = step(queued, { type: 'ACCEPT' });
  const staleQueued = { ...queued, task: { ...queued.task, revision: 2 } };
  const reconnect = transition(staleQueued, { type: 'SET_RUNNER_ONLINE', online: true });
  assert.match(reconnect.error, /stale/);
  assert.equal(reconnect.state.runner.online, false);
  assert.equal(reconnect.state.task.status, 'queued');
  assert.equal(reconnect.state.events.filter((event) => event.kind === 'run').length, 0);
});

test('offline running state cannot complete and cannot be withdrawn', () => {
  let state = pledge(createState());
  state = step(state, { type: 'ACCEPT' });
  state = step(state, { type: 'SET_RUNNER_ONLINE', online: false });
  assert.equal(state.task.status, 'running');
  assert.ok(transition(state, { type: 'COMPLETE' }).error);
  assert.ok(transition(state, { type: 'WITHDRAW' }).error);
  state = step(state, { type: 'SET_RUNNER_ONLINE', online: true });
  state = step(state, { type: 'COMPLETE' });
  assert.equal(state.task.status, 'review');
});

test('enforces stage order and repeated completion cannot duplicate a result', () => {
  assert.ok(transition(createState(), { type: 'ACCEPT' }).error);
  assert.ok(transition(createState(), { type: 'COMPLETE' }).error);
  assert.ok(transition(createState(), { type: 'APPROVE' }).error);
  let state = pledge(createState());
  state = step(state, { type: 'ACCEPT' });
  assert.ok(transition(state, { type: 'REVISE_TASK' }).error);
  state = step(state, { type: 'COMPLETE' });
  const repeated = transition(state, { type: 'COMPLETE' });
  assert.ok(repeated.error);
  assert.deepEqual(plain(repeated.state.result), plain(state.result));
  assert.equal(repeated.state.events.length, state.events.length);
});

test('insufficient allowance cannot produce the fixed sample result', () => {
  for (const allowance of [
    { minutes: 11, maxTokens: 42000 },
    { minutes: 12, maxTokens: 41999 },
  ]) {
    let state = pledge(createState(), allowance);
    state = step(state, { type: 'ACCEPT' });
    const before = plain(state);
    const completed = transition(state, { type: 'COMPLETE' });
    assert.match(completed.error, /needs 42,000 tokens and 12 minutes/);
    assert.deepEqual(plain(completed.state), before);
    assert.equal(completed.state.result, null);
    assert.equal(completed.state.task.status, 'running');
  }
});

test('rejection retains sample consumption only after sufficient allowance', () => {
  let state = pledge(createState(), { minutes: 12, maxTokens: 42000, device: 'hosted' });
  state = step(state, { type: 'ACCEPT' });
  state = step(state, { type: 'COMPLETE' });
  state = step(state, { type: 'REJECT' });
  assert.equal(state.task.status, 'changes_requested');
  assert.equal(state.result.status, 'changes_requested');
  assert.equal(state.result.minutesUsed, 12);
  assert.equal(state.result.tokensUsed, 42000);
});

test('is immutable, JSON-roundtrippable, deterministic, and resettable', () => {
  const initial = createState();
  const before = JSON.stringify(initial);
  const changed = pledge(initial);
  assert.equal(JSON.stringify(initial), before);
  assert.notEqual(changed, initial);
  const accepted = step(JSON.parse(JSON.stringify(changed)), { type: 'ACCEPT' });
  assert.deepEqual(plain(accepted.events.map((event) => event.id)), [
    'demo-event-001',
    'demo-event-002',
    'demo-event-003',
  ]);

  const actions = [
    { type: 'PLEDGE_AGENT', agent: 'Codex', minutes: 40, device: 'personal' },
    { type: 'ACCEPT' },
    { type: 'COMPLETE' },
    { type: 'APPROVE' },
  ];
  const replay = () => actions.reduce((state, action) => step(state, action), createState());
  assert.deepEqual(replay(), replay());
  assert.deepEqual(transition(replay(), { type: 'RESET' }).state, createState());
  assert.ok(transition(null, { type: 'COMPLETE' }).error);
});
