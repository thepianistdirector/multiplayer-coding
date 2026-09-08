import assert from 'node:assert/strict';
import test from 'node:test';
import { localDatabaseTarget } from './database-url-safety.mjs';

test('accepts only explicit loopback PostgreSQL targets and redacts credentials from display', () => {
  const target = localDatabaseTarget(
    'postgresql://app_user:private-password@127.0.0.1:54322/tanduna_test?sslmode=disable',
  );
  assert.equal(target.display, '127.0.0.1:54322/tanduna_test');
  assert.equal(target.display.includes('app_user'), false);
  assert.equal(target.display.includes('private-password'), false);
  assert.equal(target.display.includes('sslmode'), false);

  assert.equal(localDatabaseTarget('postgres://localhost/local').display, 'localhost:5432/local');
  assert.equal(localDatabaseTarget('postgres://[::1]:5433/local').display, '[::1]:5433/local');
});

test('rejects remote, non-PostgreSQL, and database-less targets', () => {
  for (const value of [
    'postgres://db.example.com/tanduna',
    'https://localhost/tanduna',
    'postgres://localhost',
    'not-a-url',
  ]) {
    assert.throws(() => localDatabaseTarget(value));
  }
});
