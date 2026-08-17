#!/usr/bin/env node
import { spawn } from 'node:child_process';

console.log('Starting optional local services. File persistence does not require Docker.');
console.log('If Docker is available, a Postgres container can be started for SQL integration.');

if (process.env.START_POSTGRES === '1') {
  const child = spawn(
    'docker',
    [
      'run',
      '--rm',
      '--name',
      'multiplayer-pg',
      '-e',
      'POSTGRES_PASSWORD=postgres',
      '-e',
      'POSTGRES_DB=multiplayer',
      '-p',
      '54322:5432',
      'postgres:16',
    ],
    { stdio: 'inherit' },
  );
  child.on('exit', (code) => process.exit(code ?? 0));
} else {
  console.log('PERSISTENCE_MODE=file is the default. Set START_POSTGRES=1 to launch Docker Postgres.');
}
