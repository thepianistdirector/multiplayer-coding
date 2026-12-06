(function installMultiplayerDemo(root) {
  'use strict';

  const AGENTS = new Set(['Codex', 'Claude Code']);
  const DEVICES = new Set(['personal', 'team', 'hosted']);
  const MAX_MINUTES = 120;
  const DEFAULT_MAX_TOKENS = 1000000;
  const MAX_TOKENS = 1000000000000;

  function createState() {
    return {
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
    };
  }

  function cloneState(state) {
    return {
      ...state,
      project: { ...state.project },
      task: { ...state.task },
      pledge: state.pledge ? { ...state.pledge } : null,
      runner: { ...state.runner },
      events: state.events.map((event) => ({ ...event })),
      result: state.result ? { ...state.result } : null,
      _demo: { nextEventId: state._demo?.nextEventId ?? state.events.length + 1 },
    };
  }

  function isDemoState(state) {
    return Boolean(
      state &&
      typeof state === 'object' &&
      state.project &&
      state.task &&
      state.runner &&
      typeof state.runner.online === 'boolean' &&
      Array.isArray(state.events),
    );
  }

  function fail(state, message) {
    return { state, error: message };
  }

  function addEvent(state, label, kind) {
    const ordinal = state._demo.nextEventId;
    state.events.push({
      id: `demo-event-${String(ordinal).padStart(3, '0')}`,
      label,
      kind,
    });
    state._demo.nextEventId = ordinal + 1;
  }

  function deviceLabel(device) {
    if (device === 'team') return 'organization-owned team runner';
    if (device === 'hosted') return 'illustrative hosted VM';
    return 'personal machine';
  }

  function startAutomatically(state) {
    state.task.status = 'running';
    addEvent(
      state,
      `Demo execution started automatically on the ${deviceLabel(state.pledge.device)} after approval.`,
      'run',
    );
  }

  function transition(inputState, action) {
    if (action?.type === 'RESET') {
      return { state: createState(), error: null };
    }
    if (!isDemoState(inputState)) {
      return fail(inputState, 'Invalid demo state.');
    }

    const state = cloneState(inputState);
    if (!action || typeof action !== 'object' || typeof action.type !== 'string') {
      return fail(state, 'Invalid demo action.');
    }

    switch (action.type) {
      case 'PLEDGE_AGENT': {
        const device = action.device ?? 'personal';
        const maxTokens = action.maxTokens ?? DEFAULT_MAX_TOKENS;
        if (state.task.status !== 'open') {
          return fail(state, 'An agent can only be pledged to an open demo task.');
        }
        if (!AGENTS.has(action.agent)) {
          return fail(state, 'Choose Codex or Claude Code for this demo.');
        }
        if (
          !Number.isInteger(action.minutes) ||
          action.minutes <= 0 ||
          action.minutes > MAX_MINUTES
        ) {
          return fail(state, 'Agent minutes must be a positive integer no greater than 120.');
        }
        if (!DEVICES.has(device)) {
          return fail(state, 'Choose a personal, team, or hosted demo runner.');
        }
        if (!Number.isSafeInteger(maxTokens) || maxTokens <= 0 || maxTokens > MAX_TOKENS) {
          return fail(
            state,
            'Maximum tokens must be a positive safe integer no greater than 1000000000000.',
          );
        }
        state.pledge = {
          agent: action.agent,
          minutes: action.minutes,
          device,
          maxTokens,
          taskRevision: state.task.revision,
        };
        state.task.status = 'pledged';
        addEvent(
          state,
          `Demo pledge: ${action.agent} on a ${deviceLabel(device)} for up to ${action.minutes} minutes and ${maxTokens} tokens, bound to task revision ${state.task.revision}.`,
          'pledge',
        );
        return { state, error: null };
      }

      case 'WITHDRAW': {
        if (!['pledged', 'queued'].includes(state.task.status) || !state.pledge) {
          return fail(state, 'Only a demo pledge that has not started can be withdrawn.');
        }
        state.pledge = null;
        state.task.status = 'open';
        addEvent(state, 'Demo pledge withdrawn before execution started.', 'withdrawal');
        return { state, error: null };
      }

      case 'ACCEPT': {
        if (state.task.status !== 'pledged' || !state.pledge) {
          return fail(state, 'Only a pledged demo task can be accepted.');
        }
        if (state.pledge.taskRevision !== state.task.revision) {
          return fail(state, 'The demo pledge is stale for the current task revision.');
        }
        addEvent(state, 'Demo maintainer accepted the pre-authorized agent pledge.', 'approval');
        if (state.runner.online) {
          startAutomatically(state);
        } else {
          state.task.status = 'queued';
          addEvent(state, 'Demo execution queued until the selected runner is online.', 'queue');
        }
        return { state, error: null };
      }

      case 'SET_RUNNER_ONLINE': {
        if (typeof action.online !== 'boolean') {
          return fail(state, 'Runner availability must be true or false.');
        }
        if (state.runner.online === action.online) {
          return { state, error: null };
        }
        if (
          action.online &&
          state.task.status === 'queued' &&
          state.pledge &&
          state.pledge.taskRevision !== state.task.revision
        ) {
          return fail(state, 'The queued demo pledge is stale for the current task revision.');
        }
        state.runner.online = action.online;
        addEvent(
          state,
          `Demo runner is now ${action.online ? 'online' : 'offline'}; no credentials or network access are used.`,
          'runner',
        );
        if (action.online && state.task.status === 'queued' && state.pledge) {
          startAutomatically(state);
        }
        return { state, error: null };
      }

      case 'COMPLETE': {
        if (state.task.status !== 'running' || !state.pledge) {
          return fail(state, 'Only a running demo task can complete.');
        }
        if (!state.runner.online) {
          return fail(state, 'The demo runner must be online before completion can be recorded.');
        }
        if (state.pledge.maxTokens < 42000 || state.pledge.minutes < 12) {
          return fail(
            state,
            'This sample run needs 42,000 tokens and 12 minutes. Reset the preview to increase the allowance.',
          );
        }
        state.task.status = 'review';
        state.result = {
          title: 'Multilingual customer portal',
          files: 3,
          checks: 12,
          tokensUsed: 42000,
          minutesUsed: 12,
          status: 'awaiting_review',
        };
        addEvent(state, 'Demo produced an illustrative sample result for human review.', 'result');
        return { state, error: null };
      }

      case 'APPROVE': {
        if (state.task.status !== 'review' || !state.result) {
          return fail(state, 'Only a demo result awaiting review can be approved.');
        }
        state.task.status = 'completed';
        state.result.status = 'accepted';
        addEvent(state, 'Demo reviewer accepted the illustrative result.', 'review');
        return { state, error: null };
      }

      case 'REJECT': {
        if (state.task.status !== 'review' || !state.result) {
          return fail(state, 'Only a demo result awaiting review can request changes.');
        }
        state.task.status = 'changes_requested';
        state.result.status = 'changes_requested';
        addEvent(state, 'Demo reviewer requested changes to the illustrative result.', 'review');
        return { state, error: null };
      }

      case 'REVISE_TASK': {
        if (!['open', 'pledged', 'queued'].includes(state.task.status)) {
          return fail(state, 'The demo task can only be revised before execution starts.');
        }
        state.task.revision += 1;
        state.task.status = 'open';
        state.pledge = null;
        addEvent(
          state,
          `Demo task revised to revision ${state.task.revision}; any prior pledge was cleared.`,
          'revision',
        );
        return { state, error: null };
      }

      default:
        return fail(state, 'Unknown demo action.');
    }
  }

  const api = { createState, transition };
  root.MultiplayerDemo = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
