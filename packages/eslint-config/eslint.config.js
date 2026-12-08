import js from '@eslint/js';
import globals from 'globals';
import importX from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

/**
 * Shared ESLint flat config for the MULTIPLAYER monorepo.
 *
 * Intent: a blocking gate for real defects, not a style linter.
 * Formatting belongs to Prettier (`pnpm format` / `format:check`).
 *
 * Disabled cosmetic / noisy rules (and why):
 * - stylistic formatting (indent, quotes, semi, comma-dangle, max-len): Prettier
 * - @typescript-eslint/consistent-type-imports, consistent-type-definitions,
 *   array-type: import/type style churn on an existing tree
 * - import-x/order: same, cosmetic import sorting
 * - import-x/no-unresolved: TypeScript already resolves workspace imports;
 *   the ESLint resolver is unreliable with `workspace:*` and path aliases
 * - no-console: production boot uses console.warn for unsupported live modes
 * - no-undef: TypeScript reports this; Node/browser/worker globals differ per app
 * - @typescript-eslint/no-empty-object-type: cosmetic empty-interface style
 * - @typescript-eslint/no-require-imports: Next/CJS interop in tooling files
 * - @typescript-eslint/triple-slash-reference: Next writes next-env.d.ts; ignored above
 * - @typescript-eslint/no-unused-vars in tests: existing suites have unused
 *   imports; WP-5 cannot rewrite them. The rule stays on for app/src.
 *
 * Kept as errors:
 * - unused bindings (except `_` prefix)
 * - eqeqeq (null exempt)
 * - no-eval / no-implied-eval / no-new-func / no-debugger / no-var
 * - @typescript-eslint/no-explicit-any
 * - import-x/no-duplicates, import-x/no-self-import
 */
export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      '**/target/**',
      '**/.data/**',
      '**/test-results/**',
      '**/playwright-report/**',
      '**/.turbo/**',
      '**/.wrangler/**',
      '**/.open-next/**',
      '**/*.tsbuildinfo',
      'pnpm-lock.yaml',
      '**/next-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    plugins: {
      'import-x': importX,
    },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-console': 'off',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-debugger': 'error',
      'no-var': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'off',
      '@typescript-eslint/consistent-type-definitions': 'off',
      '@typescript-eslint/array-type': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/triple-slash-reference': 'off',
      'import-x/no-unresolved': 'off',
      'import-x/order': 'off',
      'import-x/no-duplicates': 'error',
      'import-x/no-self-import': 'error',
    },
  },
  {
    files: ['**/*.{test,spec}.{ts,tsx}', '**/tests/**/*.{ts,tsx}', '**/test/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
);
