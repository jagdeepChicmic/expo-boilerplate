const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const eslintPluginPrettierRecommended = require('eslint-plugin-prettier/recommended');

module.exports = defineConfig([
  // Lint EVERYTHING (root files, src, scripts, config) except generated output.
  globalIgnores([
    'node_modules/',
    '.expo/',
    'dist/',
    'web-build/',
    'coverage/',
    'ios/',
    'android/',
    'assets/',
    '.scannerwork/',
    'scripts/security/', // vendored security-kit: keep byte-identical to the kit
  ]),
  expoConfig,
  eslintPluginPrettierRecommended,
  {
    // Node/CommonJS tooling files
    files: ['*.config.js', 'scripts/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        __dirname: 'readonly',
        module: 'writable',
        require: 'readonly',
        process: 'readonly',
        console: 'readonly',
      },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // Jest setup/mocks legitimately use require() inside jest.mock factories
    files: ['jest.setup.ts', 'src/__tests__/**', 'src/__mocks__/**'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);
