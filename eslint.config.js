import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// TypeScript configs ship a global base config; scope it to our .ts sources so
// the browser/test JavaScript keeps the plain espree parser.
const typescriptConfigs = tseslint.configs.recommended.map((config) => ({
  ...config,
  files: config.files ?? ['**/*.ts'],
}));

export default [
  {
    ignores: [
      'node_modules/**',
      '.npm-cache/**',
      '.tmp/**',
      'coverage/**',
      'docs/assets/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  js.configs.recommended,
  ...typescriptConfigs,
  {
    files: ['src/**/*.ts', 'scripts/**/*.ts', 'eslint.config.js', 'playwright.config.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    // `no-undef` and the core `no-unused-vars` do not understand TS types;
    // typescript-eslint replaces both with type-aware equivalents.
    files: ['src/**/*.ts', 'scripts/**/*.ts'],
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['public/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.browser },
    },
  },
  {
    files: ['test/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['test/e2e/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['**/*.js'],
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
];
