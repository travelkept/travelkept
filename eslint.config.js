// Lint rules (spec/implementation-guidelines.md, "Static checks"). Every restriction carries a
// message that says what to do instead.
import comments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import js from "@eslint/js";
import tseslint from "typescript-eslint";

// Each side effect belongs to one area. Everywhere else in src the global is off limits.
const ownedGlobals = [
  {
    names: ["fetch", "XMLHttpRequest", "WebSocket"],
    owner: "providers",
    message:
      "Network access belongs in src/providers, behind a provider interface. Call the provider instead.",
  },
  {
    names: ["indexedDB", "localStorage", "sessionStorage"],
    owner: "storage",
    message: "Device storage belongs in src/storage. Add a function to its index.ts and call that.",
  },
  {
    names: ["navigator"],
    owner: "platform",
    message:
      "Environment checks belong in src/platform. Ask it for a capability instead of inspecting the browser.",
  },
];

const pureOnly = ["window", "document"].map((name) => ({
  name,
  message: "src/domain is pure: no browser globals. Take the value as an argument instead.",
}));

const restrictedGlobalsFor = (area) => [
  ...ownedGlobals
    .filter(({ owner }) => owner !== area)
    .flatMap(({ names, message }) => names.map((name) => ({ name, message }))),
  ...(area === "domain" ? pureOnly : []),
];

const areas = ["domain", "storage", "providers", "platform", "ui"];

const impureSyntax = [
  ["CallExpression[callee.object.name='Date'][callee.property.name='now']", "the current time"],
  ["NewExpression[callee.name='Date'][arguments.length=0]", "the current time"],
  ["CallExpression[callee.object.name='Math'][callee.property.name='random']", "randomness"],
  ["CallExpression[callee.object.name='crypto']", "generated ids"],
].map(([selector, what]) => ({
  selector,
  message: `src/domain is pure: take ${what} as an argument so tests control it.`,
}));

export default tseslint.config(
  { ignores: ["dist", "tests/fixtures"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  comments.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // A suppressed check is a failed check. If a rule is wrong, change the rule here.
      "@eslint-community/eslint-comments/no-use": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": true, "ts-ignore": true, "ts-nocheck": true, "ts-check": false },
      ],
      // Adding a case to a union must fail everywhere the new case is not handled.
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      // Comments mark deferred work with TODO: and deliberate limits with NOTE:
      // (spec/implementation-guidelines.md). A tool-specific marker crept in once and meant nothing
      // to readers, so markers other than those two are refused.
      "no-warning-comments": ["error", { terms: ["ponytail", "fixme", "xxx", "hack"], location: "anywhere" }],
    },
  },
  // The composition root and anything else directly under src/.
  { files: ["src/*.{ts,tsx}"], rules: { "no-restricted-globals": ["error", ...restrictedGlobalsFor(null)] } },
  ...areas.map((area) => ({
    files: [`src/${area}/**`],
    rules: { "no-restricted-globals": ["error", ...restrictedGlobalsFor(area)] },
  })),
  { files: ["src/domain/**"], rules: { "no-restricted-syntax": ["error", ...impureSyntax] } },
  // Text people read uses short sentences, not semicolons. Beyond the screens, that text is built in
  // the composition root and in the storage details an error shows.
  {
    files: ["src/ui/**/*.tsx", "src/main.tsx", "src/storage/trip-file.ts", "src/storage/trip-archive.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...["JSXText[value=/;/]", "Literal[value=/; /]", "TemplateElement[value.raw=/; /]"].map((selector) => ({
          selector,
          message: "Text shown to people does not use semicolons. Split it into two sentences, or join with a comma or \"so\".",
        })),
      ],
    },
  },
  {
    files: ["**/*.{js,mjs}"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: { console: "readonly", URL: "readonly" },
    },
  },
);
