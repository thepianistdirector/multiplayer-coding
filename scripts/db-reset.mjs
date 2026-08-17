#!/usr/bin/env node
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dir = process.env.DATA_DIR ?? path.resolve(process.cwd(), '.data');
await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });
await writeFile(path.join(dir, '.gitkeep'), '');
console.log('Reset local data dir', dir);
