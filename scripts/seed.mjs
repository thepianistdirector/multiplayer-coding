#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = await import(pathToFileURL(path.join(root, 'packages/server/src/seed.ts')).href);
const persist = await import(pathToFileURL(path.join(root, 'packages/server/src/persist.ts')).href);
const app = await server.seedApp();
const file = path.resolve(process.cwd(), process.env.DATA_DIR ?? '.data', 'app.json');
await persist.persistDatabase(app.db, file);
console.log('Seeded', file, 'projects=', app.db.projects.length, 'users=', app.db.users.length);
