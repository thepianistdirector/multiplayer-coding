import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createContactEmailHandler } from '../lib/contact-email-handler';
const secret = 'whsec_' + Buffer.alloc(32, 7).toString('base64'),
  emailId = '11111111-1111-4111-8111-111111111111';
const config = {
  mode: 'resend' as const,
  destination: 'owner@example.test',
  apiKey: 'synthetic',
  webhookSecret: secret,
};
function req(
  payload: unknown = {
    type: 'email.received',
    data: { email_id: emailId, to: ['hello@tanduna.com'] },
  },
  extra: Record<string, string> = {},
) {
  const body = JSON.stringify(payload),
    signature = createHmac('sha256', Buffer.alloc(32, 7))
      .update('msg_local.1000.' + body)
      .digest('base64');
  return new Request('https://tanduna.test/api/v1/contact-email', {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      'svix-id': 'msg_local',
      'svix-timestamp': '1000',
      'svix-signature': 'v1,' + signature,
      ...extra,
    },
  });
}
function setup() {
  const acceptVerified = vi.fn().mockResolvedValue({ status: 'forwarded', id: 'synthetic' }),
    getService = vi.fn().mockResolvedValue({ destination: config.destination, acceptVerified });
  return {
    acceptVerified,
    getService,
    handle: createContactEmailHandler({ config: () => config, getService, clock: () => 1_000_000 }),
  };
}
describe('inbound contact transport', () => {
  it('disabled and incomplete configuration never initializes DB/service', async () => {
    const { getService } = setup();
    for (const configure of [
      () => null,
      () => {
        throw Error('private config');
      },
    ]) {
      const r = await createContactEmailHandler({ config: configure, getService })(req());
      expect(r.status).toBe(503);
      expect(await r.text()).not.toContain('private');
    }
    expect(getService).not.toHaveBeenCalled();
  });
  it('requires valid raw signature before lazy service acquisition', async () => {
    const s = setup();
    const r = await s.handle(req(undefined, { 'svix-signature': 'v1,invalid' }));
    expect(r.status).toBe(401);
    expect(s.getService).not.toHaveBeenCalled();
  });
  it('rejects expired, future and duplicate timestamp headers', async () => {
    const s = setup();
    for (const timestamp of ['1', '2000', '1000,1000'])
      expect((await s.handle(req(undefined, { 'svix-timestamp': timestamp }))).status).toBe(401);
    expect(s.getService).not.toHaveBeenCalled();
  });
  it('acknowledges unrelated signed event/mailbox without DB or provider', async () => {
    const s = setup();
    for (const payload of [
      { type: 'email.sent', data: {} },
      { type: 'email.received', data: { email_id: emailId, to: ['wrong@tanduna.com'] } },
    ])
      expect((await s.handle(req(payload))).status).toBe(200);
    expect(s.getService).not.toHaveBeenCalled();
  });
  it('forwards only verified identity and reports success after authoritative service return', async () => {
    const s = setup();
    const r = await s.handle(req());
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(s.acceptVerified).toHaveBeenCalledWith({ eventId: 'msg_local', emailId });
  });
  it('preserves retries on provider/storage ambiguity and hides error details', async () => {
    const s = setup();
    s.acceptVerified.mockRejectedValue(Error('private raw email and key'));
    const r = await s.handle(req());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ status: 'unavailable' });
  });
  it('bounds advertised and actual bytes before service even with dishonest content-length', async () => {
    const s = setup();
    expect((await s.handle(req(undefined, { 'content-length': '65537' }))).status).toBe(413);
    const request = new Request('https://tanduna.test/api/v1/contact-email', {
      method: 'POST',
      body: 'x'.repeat(65537),
      headers: { 'content-type': 'application/json', 'content-length': '1' },
    });
    expect((await s.handle(request)).status).toBe(413);
    expect(s.getService).not.toHaveBeenCalled();
  });
  it('refuses stale cached destination before forwarding', async () => {
    const s = setup();
    s.getService.mockResolvedValue({
      destination: 'previous@example.test',
      acceptVerified: s.acceptVerified,
    });
    expect((await s.handle(req())).status).toBe(503);
    expect(s.acceptVerified).not.toHaveBeenCalled();
  });
  it('rejects incompatible content encoding/type and non-POST without service', async () => {
    const s = setup();
    for (const extra of [{ 'content-type': 'text/plain' }, { 'content-encoding': 'gzip' }])
      expect((await s.handle(req(undefined, extra))).status).toBe(415);
    expect((await s.handle(new Request('https://tanduna.test'))).status).toBe(405);
    expect(s.getService).not.toHaveBeenCalled();
  });
});
