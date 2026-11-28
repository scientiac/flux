// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    rules: {
      // `// ...` between JSX children renders as text and crashes on native.
      'react/jsx-no-comment-textnodes': 'error',
    },
  },
]);
