import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'playwright-report', 'test-results', 'review-screenshots'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },  {
    extends: [js.configs.recommended],
    files: ['server/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
    rules: {
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // Only server/db may touch the SQLite driver; see docs/auth-and-user-model.md.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(node:)?sqlite3?$|better-sqlite3',
              message: 'Import the database driver only in server/db/.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['server/db/**/*.js'],
    rules: { 'no-restricted-imports': 'off' },
  },
)
