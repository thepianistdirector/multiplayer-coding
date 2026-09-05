import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function isRepositoryFile(url) {
  if (!url.startsWith('file:')) return false;
  const relative = path.relative(repositoryRoot, fileURLToPath(url));
  return (
    (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) &&
    !relative.split(path.sep).includes('node_modules')
  );
}

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (originalError) {
    if (
      originalError?.code !== 'ERR_MODULE_NOT_FOUND' ||
      !context.parentURL ||
      !isRepositoryFile(context.parentURL) ||
      !specifier.startsWith('.') ||
      !specifier.endsWith('.js')
    ) {
      throw originalError;
    }

    const fallback = new URL(`${specifier.slice(0, -3)}.ts`, context.parentURL);
    if (!isRepositoryFile(fallback.href)) throw originalError;
    try {
      return await nextResolve(fallback.href, context);
    } catch {
      throw originalError;
    }
  }
}

export async function load(url, context, nextLoad) {
  if (!url.endsWith('.ts') || !isRepositoryFile(url)) {
    return nextLoad(url, context);
  }

  const fileName = fileURLToPath(url);
  const source = await readFile(fileName, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      isolatedModules: true,
    },
    fileName,
    reportDiagnostics: true,
  });
  const errors = (compiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length > 0) {
    throw new SyntaxError(ts.formatDiagnostics(errors, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => repositoryRoot,
      getNewLine: () => '\n',
    }));
  }
  return { format: 'module', source: compiled.outputText, shortCircuit: true };
}
