import js from "@eslint/js";

const globals = Object.fromEntries(
  [
    "AbortSignal",
    "console",
    "crypto",
    "fetch",
    "Request",
    "Response",
    "TextEncoder",
    "URL",
    "URLSearchParams",
  ].map((name) => [name, "readonly"]),
);

export default [
  { ignores: [".wrangler/**", "coverage/**"] },
  {
    ...js.configs.recommended,
    files: ["src/**/*.mjs", "test/**/*.mjs"],
    languageOptions: { globals },
  },
  {
    ...js.configs.recommended,
    files: ["web/**/*.mjs", "web/**/*.js"],
    languageOptions: {
      globals: Object.fromEntries(
        [
          "caches",
          "document",
          "fetch",
          "FormData",
          "history",
          "location",
          "navigator",
          "performance",
          "Response",
          "self",
          "setInterval",
          "URL",
          "URLSearchParams",
          "window",
        ].map((name) => [name, "readonly"]),
      ),
    },
  },
];
