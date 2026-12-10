import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { hashPassword, verifyPassword } from '../src/app.js';
import { createTestApp, testQuery } from './helpers/test-app.js';

describe('password hashing', () => {
  it('salts hashes so the same password never stores plaintext or a repeat', () => {
    const password = 'correct-horse';
    const first = hashPassword(password);
    const second = hashPassword(password);
    expect(first).not.toBe(second);
    expect(first.startsWith('scrypt:')).toBe(true);
    expect(first.split(':')).toHaveLength(3);
    expect(first).not.toContain(password);
    expect(second).not.toContain(password);
    expect(verifyPassword(password, first)).toBe(true);
    expect(verifyPassword(password, second)).toBe(true);
    expect(verifyPassword('wrong-password', first)).toBe(false);
    expect(verifyPassword(password, 'not-a-hash')).toBe(false);
  });

  it('signs in with a correct password and rejects a wrong one', async () => {
    const app = await createTestApp();
    const password = 'secret-pass';
    await app.createSeedUser({ id: 'usr_t', email: 't@local.test', username: 'tee', displayName: 'T', password });
    const [stored] = await testQuery<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', ['usr_t']);
    expect(stored!.password_hash.startsWith('scrypt:')).toBe(true);
    expect(stored!.password_hash).not.toContain(password);
    await expect(app.signIn('t@local.test', 'nope')).rejects.toThrow(DomainError);
    await expect(app.signIn('t@local.test', 'nope')).rejects.toThrow(/Invalid credentials/);
    const session = await app.signIn('t@local.test', password);
    expect(session.user.id).toBe('usr_t');
    expect(session.token).toBeTruthy();
  });

  it('verifyPassword returns false for distinct hash lengths without throwing', () => {
    expect(() => verifyPassword('password', 'scrypt:00:00')).not.toThrow();
    expect(verifyPassword('password', 'scrypt:00:00')).toBe(false);
    const real = hashPassword('password');
    const salt = real.split(':')[1];
    const short = `scrypt:${salt}:ab`;
    expect(() => verifyPassword('password', short)).not.toThrow();
    expect(verifyPassword('password', short)).toBe(false);
  });

  it('signIn runs a dummy verify when the email is unknown', async () => {
    const app = await createTestApp();
    await expect(app.signIn('nobody@local.test', 'whatever')).rejects.toThrow(DomainError);
    await expect(app.signIn('nobody@local.test', 'whatever')).rejects.toThrow(/Invalid credentials/);
  });
});

