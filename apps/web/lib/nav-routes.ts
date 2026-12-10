import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const DYNAMIC = /^\[[^\]]+\]$/;

export function collectAppRoutes(appDir: string): string[] {
  const routes: string[] = [];

  function walk(dir: string): void {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (entry === 'page.tsx' || entry === 'page.ts' || entry === 'route.ts') {
        // A folder in parentheses groups files without being part of the address.
        const rel = relative(appDir, dir).replaceAll('\\', '/').split('/').filter((part) => !part.startsWith('(')).join('/');
        routes.push(rel === '' ? '/' : `/${rel}`);
      }
    }
  }

  walk(appDir);
  return routes.sort();
}

export function routeToRegex(route: string): RegExp {
  const body = route
    .split('/')
    .map((segment) => {
      if (segment === '') return '';
      if (DYNAMIC.test(segment)) return '[^/]+';
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return new RegExp(`^${body}$`);
}

export function extractInternalHrefs(source: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /\bhref=["'](\/[^"'?#]*)/g,
    /\bhref=\{["'](\/[^"'?#]*)/g,
    /\bhref=\{`(\/[^`]*)`/g,
    /\baction=["'](\/[^"'?#]*)/g,
    /\bredirect\(["'](\/[^"'?#]*)/g,
    /\bredirect\(`(\/[^`]*)`/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const raw = match[1];
      if (!raw || raw.startsWith('//')) continue;
      const normalized = raw.replace(/\$\{[^}]+\}/g, ':param').replace(/\/$/, '') || '/';
      found.add(normalized);
    }
  }
  return [...found];
}

export function hrefMatchesRoute(href: string, routes: string[]): boolean {
  const path = href.split('?')[0]?.split('#')[0] ?? href;
  const concrete = path.replaceAll(':param', 'x');
  return routes.some((route) => routeToRegex(route).test(concrete === '' ? '/' : concrete));
}

export function scanSourceFiles(root: string, files: string[]): Array<{ file: string; href: string }> {
  const routes = collectAppRoutes(join(root, 'app'));
  const dead: Array<{ file: string; href: string }> = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const href of extractInternalHrefs(source)) {
      if (!hrefMatchesRoute(href, routes)) {
        dead.push({ file: relative(root, file), href });
      }
    }
  }
  return dead;
}

export function listSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === '.next') continue;
      listSourceFiles(full, acc);
      continue;
    }
    if (entry.endsWith('.tsx') || entry.endsWith('.ts')) acc.push(full);
  }
  return acc;
}
