// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'prototypes'] },
  {
    files: ['**/*.{ts,tsx,js}'],
    extends: [js.configs.recommended, ...tseslint.configs.strict],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  // The simulation engine must stay pure, framework-free and deterministic (docs/ARCHITECTURE.md, D012).
  {
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-dom', 'react/*', '@xyflow/*', '**/ui', '**/ui/**'],
              message: 'src/sim must not depend on React, React Flow or UI code.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded Rng (determinism, D012).' },
        { object: 'Date', property: 'now', message: 'Use simulation time (determinism, D012).' },
      ],
      'no-restricted-globals': ['error', 'window', 'document', 'performance', 'requestAnimationFrame'],
    },
  },
  // Only the diagram view may use React Flow, so it can be swapped later (D010).
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: ['src/ui/diagram/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ group: ['@xyflow/*'], message: 'Only src/ui/diagram may import React Flow (D010).' }],
        },
      ],
    },
  },
  // Command-line tools run in Node (D125).
  { files: ['scripts/**/*.ts'], languageOptions: { globals: globals.node } },
  prettier,
);
