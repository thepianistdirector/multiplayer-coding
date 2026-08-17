#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const NAME = 'multiplayer-pg';
const IMAGE = 'postgres:18';
const HOST_PORT = '54322';

async function inspectRunning() {
  try {
    const { stdout } = await execFileAsync('docker', ['inspect', '-f', '{{.State.Running}}', NAME]);
    return stdout.trim();
  } catch {
    return null;
  }
}

async function waitForReady() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      await execFileAsync('docker', ['exec', NAME, 'pg_isready', '-U', 'postgres', '-d', 'multiplayer']);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error('multiplayer-pg did not become ready');
}

const state = await inspectRunning();
if (state === 'true') {
  console.log('Reusing running multiplayer-pg on port', HOST_PORT);
} else if (state === 'false') {
  await execFileAsync('docker', ['start', NAME]);
  console.log('Started existing multiplayer-pg');
} else {
  await execFileAsync('docker', [
    'run',
    '-d',
    '--name',
    NAME,
    '-e',
    'POSTGRES_USER=postgres',
    '-e',
    'POSTGRES_PASSWORD=postgres',
    '-e',
    'POSTGRES_DB=multiplayer',
    '-p',
    `${HOST_PORT}:5432`,
    IMAGE,
  ]);
  console.log('Created multiplayer-pg from', IMAGE);
}

await waitForReady();
console.log('Postgres is ready at postgres://postgres:postgres@localhost:54322/multiplayer');
