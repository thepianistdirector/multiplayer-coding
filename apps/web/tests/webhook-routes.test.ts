import { DomainError } from '@multiplayer/domain';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { POST as postBillingWebhook } from '../app/api/v1/billing/webhook/route';
import { POST as postGitHubWebhook } from '../app/api/v1/github/webhook/route';

const state = vi.hoisted(() => ({
  app: null as unknown,
  saveApp: vi.fn(),
}));

vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: (...args: unknown[]) => state.saveApp(...args),
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function independentlyBrandedError(code: string, message: string): Error {
  const error = Object.assign(new Error(message), { name: 'DomainError', code, details: {} });
  Object.defineProperty(error, Symbol.for('@multiplayer/domain/DomainError'), { value: true });
  return error;
}

// What GitHub's delivery log must show: which delivery published a verdict that had failed.
const RECONCILED = [{ pullNumber: 1, status: 'BOUNCED', publishState: 'PUBLISHED' }];

const providers = [
  {
    name: 'GitHub',
    mutationName: 'applyGitHubWebhook',
    post: postGitHubWebhook,
    // Each GitHub delivery also finishes a few Gauntlet runs a crash or outage left behind.
    extra: () => ({ reconcileGauntlet: vi.fn(async () => RECONCILED) }),
    request: () =>
      new Request('http://localhost/api/v1/github/webhook', {
        method: 'POST',
        body: '{"action":"opened"}',
        headers: {
          'x-github-delivery': 'delivery-1',
          'x-github-event': 'pull_request',
          'x-hub-signature-256': 'sha256=github-signature',
        },
      }),
  },
  {
    name: 'billing',
    mutationName: 'applyBillingWebhook',
    post: postBillingWebhook,
    extra: () => ({}),
    request: () =>
      new Request('http://localhost/api/v1/billing/webhook', {
        method: 'POST',
        body: '{"type":"checkout.session.completed"}',
        headers: { 'x-signature': 'billing-signature' },
      }),
  },
] as const;

beforeEach(() => {
  vi.stubEnv('GITHUB_WEBHOOK_SECRET', 'test-only-github-verifier');
  vi.stubEnv('LEMONSQUEEZY_WEBHOOK_SECRET', 'test-only-billing-verifier');
  state.app = null;
  state.saveApp.mockReset();
  state.saveApp.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllEnvs());

test.each(['', ' ', 'dev-github-webhook-secret', 'dev-lemonsqueezy-secret', ' dev-github-webhook-secret ', '\tdev-lemonsqueezy-secret\n'])('disabled ingress refuses before reading a body: %s', async (secret) => {
  vi.stubEnv('GITHUB_WEBHOOK_SECRET', secret);
  vi.stubEnv('LEMONSQUEEZY_WEBHOOK_SECRET', secret);
  for (const provider of providers) {
    const req = provider.request();
    const read = vi.spyOn(req, 'text');
    const response = await provider.post(req);
    expect(response.status).toBe(503);
    expect(read).not.toHaveBeenCalled();
    expect(state.saveApp).not.toHaveBeenCalled();
  }
});

describe.each(providers)('$name webhook route', ({ mutationName, post, request, extra }) => {
  test('waits for the authoritative mutation before saving and acknowledging', async () => {
    const event = { id: 'event-1', duplicate: false };
    const pendingMutation = deferred<typeof event>();
    const mutation = vi.fn(() => pendingMutation.promise);
    const extras: Record<string, ReturnType<typeof vi.fn>> = extra();
    const app = { [mutationName]: mutation, ...extras };
    state.app = app;

    let settled = false;
    const responsePromise = post(request()).finally(() => {
      settled = true;
    });

    await vi.waitFor(() => expect(mutation).toHaveBeenCalledOnce());
    expect(state.saveApp).not.toHaveBeenCalled();
    expect(settled).toBe(false);

    pendingMutation.resolve(event);
    const response = await responsePromise;

    expect(state.saveApp).toHaveBeenCalledOnce();
    expect(state.saveApp).toHaveBeenCalledWith(app);
    if (extras.reconcileGauntlet) {
      expect(extras.reconcileGauntlet).toHaveBeenCalledWith(5);
      expect(extras.reconcileGauntlet.mock.invocationCallOrder[0]!).toBeLessThan(state.saveApp.mock.invocationCallOrder[0]!);
    }
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(extras.reconcileGauntlet ? { ok: true, event, reconciled: RECONCILED } : { ok: true, event });
  });

  test('maps an awaited domain rejection and never saves', async () => {
    state.app = {
      [mutationName]: vi.fn().mockRejectedValue(new DomainError('INVALID_INPUT', 'invalid webhook')),
    };

    const response = await post(request());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'INVALID_INPUT', message: 'invalid webhook' },
    });
    expect(state.saveApp).not.toHaveBeenCalled();
  });

  test('maps a domain rejection from another module copy', async () => {
    state.app = {
      [mutationName]: vi.fn().mockRejectedValue(independentlyBrandedError('INVALID_INPUT', 'invalid webhook')),
    };

    const response = await post(request());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'INVALID_INPUT', message: 'invalid webhook' },
    });
    expect(state.saveApp).not.toHaveBeenCalled();
  });

  test('propagates an unexpected awaited rejection and never returns a false success', async () => {
    const failure = new Error('provider mutation failed unexpectedly');
    state.app = { [mutationName]: vi.fn().mockRejectedValue(failure) };

    await expect(post(request())).rejects.toBe(failure);
    expect(state.saveApp).not.toHaveBeenCalled();
  });

  test('does not map an unbranded domain-shaped rejection', async () => {
    const failure = Object.assign(new Error('invalid webhook'), { name: 'DomainError', code: 'INVALID_INPUT' });
    state.app = { [mutationName]: vi.fn().mockRejectedValue(failure) };

    await expect(post(request())).rejects.toBe(failure);
    expect(state.saveApp).not.toHaveBeenCalled();
  });
});
