// ESLint as the Obsidian community directory's review runs it: eslint-plugin-obsidianmd's "scanner-equivalent"
// configuration (its docs/configuration.md), plus the stricter layer the scanner uses for newly submitted plugins.
// Run `npm run lint` before a release; the review shows anything it reports on the listing's scorecard.
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  ...obsidianmd.configs.recommended,

  {
    files: ["**/*.{ts,cts,mts,tsx,js,cjs,mjs,jsx}"],
    rules: {
      // Security: errors in the review
      "no-eval": "error",
      "no-unsanitized/method": "error",
      "no-unsanitized/property": "error",
      "obsidianmd/regex-lookbehind": "error",
      "obsidianmd/no-forbidden-elements": "error",

      // Off in the review (covered by TypeScript or too noisy)
      "no-undef": "off",
      "@typescript-eslint/restrict-template-expressions": "off",
      "@typescript-eslint/no-base-to-string": "off",
      "import/no-unresolved": "off",

      // The stricter layer for new submissions
      "@typescript-eslint/no-unsafe-member-access": "warn",
      "@typescript-eslint/no-unsafe-assignment": "warn",
      "@typescript-eslint/no-unsafe-argument": "warn",
      "@typescript-eslint/no-unsafe-call": "warn",
      "@typescript-eslint/no-unsafe-return": "warn",
      "obsidianmd/commands/no-command-in-command-id": "warn",
      "obsidianmd/commands/no-plugin-id-in-command-id": "warn",
      "obsidianmd/settings-tab/no-manual-html-headings": "error",
      "obsidianmd/settings-tab/no-problematic-settings-headings": "error",
      "obsidianmd/sample-names": "error",
      "obsidianmd/no-sample-code": "error",
      "obsidianmd/platform": "error",
      "obsidianmd/no-plugin-as-component": "error",
      "obsidianmd/detach-leaves": "error",
      "obsidianmd/no-static-styles-assignment": "error",
      "obsidianmd/no-view-references-in-plugin": "error",
      "obsidianmd/no-unsupported-api": "error",

      // Not in the review (13.12.2026). The plugin's `document` uses are the main window's on purpose: app visibility,
      // the body class for the view, the stylesheets that hold the fonts.
      "obsidianmd/prefer-active-doc": "off",
    },
  },

  {
    // Implied eval, once per call: the core rule in JavaScript, typescript-eslint's in TypeScript
    files: ["**/*.{js,cjs,mjs,jsx}"],
    rules: { "no-implied-eval": "error" },
  },
  {
    files: ["**/*.{ts,cts,mts,tsx}"],
    rules: { "@typescript-eslint/no-implied-eval": "error" },
  },

  {
    // The review checks these separately
    files: ["manifest.json"],
    rules: { "obsidianmd/validate-manifest": "off" },
  },
  {
    files: ["LICENSE", "LICENSE.md", "LICENSE.txt"],
    rules: { "obsidianmd/validate-license": "off" },
  },

  {
    // The review honours disable comments but does not report unused ones
    linterOptions: {
      reportUnusedDisableDirectives: "off",
      reportUnusedInlineConfigs: "off",
    },
  },

  // What the review skips: build output, tests, scripts, docs and tool configs
  globalIgnores([
    ".preview-cache",
    "main.js",
    "**/*.min.js",
    "**/{dist,build,out,release}/**/*.{js,cjs,mjs,jsx}",
    "node_modules",
    "dist",
    "build",
    "pkg",
    "test-vault",
    ".obsidian",
    "**/.obsidian/**",
    "esbuild.config.mjs",
    "version-bump.mjs",
    "**/*.test.*",
    "**/*.tests.*",
    "**/*.spec.*",
    "**/*.specs.*",
    "**/test/**",
    "**/tests/**",
    "**/__tests__/**",
    "**/mocks/**",
    "**/__mocks__/**",
    "**/*.cjs",
    "**/*.mjs",
    "**/*.cts",
    "**/*.mts",
    "**/vite*",
    "**/scripts/**",
    "**/docs/**",
    "**/i18n/**",
    "**/locale/**",
    "**/locales/**",
    "**/translations/**",
    "**/l10n/**",
    "**/testUtils**",
    "automation/**",
    "**/e2e/**",
    "**/{astro,babel,commitlint,esbuild,eslint,jest,postcss,prettier,rollup,stylelint,svelte,tailwind,tsup,webpack}.config.*",
  ]),
]);
