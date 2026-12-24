module.exports = {
  root: true,
  env: {
    browser: true,
    es2020: true,
    webextensions: true,
  },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2020,
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
  },
  settings: {
    react: { pragma: 'h', version: '18' },
  },
  plugins: ['@typescript-eslint'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
  ],
  rules: {
    '@typescript-eslint/no-unused-vars': [
      'error',
      { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
    ],
    '@typescript-eslint/explicit-function-return-type': 'off',
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/ban-ts-comment': [
      'error',
      { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': 'allow-with-description' },
    ],
    'no-console': ['error', { allow: ['warn', 'error', 'info'] }],
    'no-restricted-syntax': [
      'error',
      {
        selector:
          "CallExpression[callee.type='Identifier'][callee.name=/^(setTimeout|setInterval)$/][arguments.length>=2][arguments.1.type='Literal'][arguments.1.value=0]",
        message:
          'Avoid zero-delay timers as workarounds. Fix the root trigger/event ordering or use requestAnimationFrame/queueMicrotask instead.',
      },
      {
        selector:
          "CallExpression[callee.type='MemberExpression'][callee.property.name=/^(setTimeout|setInterval)$/][arguments.length>=2][arguments.1.type='Literal'][arguments.1.value=0]",
        message:
          'Avoid zero-delay timers as workarounds. Fix the root trigger/event ordering or use requestAnimationFrame/queueMicrotask instead.',
      },
    ],
  },
  ignorePatterns: ['dist/', 'node_modules/', 'src/popup.js'],
};
