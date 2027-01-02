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

// Vite inlines every `import.meta.env` value a file names into the built bundle, so a key read there
// would ship to every user. Only Vite's own flags are read. The whole object and computed keys are
// refused too, since either could reach any variable.
const viteFlags = /^(DEV|PROD|MODE|BASE_URL|SSR)$/;
const importMetaEnv = "MemberExpression[object.type='MetaProperty'][object.meta.name='import'][property.name='env']";
const envSyntax = [
  `MemberExpression[object.object.type='MetaProperty'][object.property.name='env']:not([computed=false][property.name=${String(viteFlags)}])`,
  `${importMetaEnv}:not(MemberExpression > ${importMetaEnv}.object)`,
].map((selector) => ({
  selector,
  message:
    "The build reads only Vite's DEV, PROD, MODE, BASE_URL and SSR. Keys are entered by each user and never built in (spec/platform.md, \"Hosting and keys\").",
}));

// The build's one defined value is read by the composition root, which hands it to the provider
// (spec/platform.md, "Hosting and keys", "Where it is named").
const clientIdSyntax = {
  selector: "Identifier[name='__SIGN_IN_CLIENT_ID__']",
  message: "Only src/main.tsx reads the sign-in client ID. Take the SignIn it builds, or pass the value in as an argument.",
};

// One line is excepted: the explanation under "Look up names automatically", whose words the user
// chose as one sentence in two halves (spec/features/timeline.md, "Looking up names automatically").
const chosenWording = "Property[key.name='explanation'] > Literal";
const uiTextSyntax = ["JSXText[value=/[;；]/]", `Literal[value=/; |；/]:not(${chosenWording})`, "TemplateElement[value.raw=/; |；/]"].map((selector) => ({
  selector,
  message: "Text shown to people does not use semicolons. Split it into two sentences, or join with a comma or \"so\".",
}));

// Words people read come from the catalogue in src/ui/words, so they follow the interface language
// (spec/platform.md, "The interface language"). This catches words written in place: in JSX, in the
// attributes that are read out or shown, and in the expressions inside either. It is partial: a
// helper that returns words is not seen, and is caught by the Chinese end-to-end tests.
const textAttribute = "JSXAttribute[name.name=/^(aria-label|aria-description|title|placeholder|alt|label)$/]";
// A child expression's strings, leaving out what is in a nested element's attributes (a class, a
// type) and what is only compared or tested for, neither of which is shown.
const childExpression = ":matches(JSXElement, JSXFragment) > JSXExpressionContainer";
const notShown = ":not(JSXAttribute *):not(BinaryExpression[operator=/^([!=]==?|in)$/] > *)";
const englishSyntax = [
  "JSXText[value=/[A-Za-z]/]",
  `${textAttribute} Literal[value=/[A-Za-z]/]`,
  `${textAttribute} TemplateElement[value.raw=/[A-Za-z]/]`,
  `${childExpression} Literal[value=/[A-Za-z]/]${notShown}`,
  `${childExpression} TemplateElement[value.raw=/[A-Za-z]/]${notShown}`,
].map((selector) => ({
  selector,
  message: "Words people read are not written in place. Add them to src/ui/words (en.ts and zh-hant.ts) and read them with useWords() or wordsFor().",
}));

// Screens whose words are not all in the catalogue yet. Each leaves the list as its Chinese is
// written, until the list is empty; nothing new joins it.
const TO_MOVE = [
  "src/ui/Account.tsx",
  "src/ui/AddPlace.tsx",
  "src/ui/App.tsx",
  "src/ui/CameraClock.tsx",
  "src/ui/ErrorNotice.tsx",
  "src/ui/FindPoints.tsx",
  "src/ui/GroupCard.tsx",
  "src/ui/GroupHeading.tsx",
  "src/ui/GroupNameDialog.tsx",
  "src/ui/GroupSheet.tsx",
  "src/ui/HistorySummary.tsx",
  "src/ui/ImportProgress.tsx",
  "src/ui/ImportSummary.tsx",
  "src/ui/KeptHistory.tsx",
  "src/ui/LassoLayer.tsx",
  "src/ui/LogEditForm.tsx",
  "src/ui/LookupLine.tsx",
  "src/ui/MapMenu.tsx",
  "src/ui/MergeLogs.tsx",
  "src/ui/NearbyPlaces.tsx",
  "src/ui/OpenInMaps.tsx",
  "src/ui/PlaceDialogs.tsx",
  "src/ui/PlaceSearchField.tsx",
  "src/ui/RecentlyDeleted.tsx",
  "src/ui/ShareImage.tsx",
  "src/ui/TodoBox.tsx",
  "src/ui/TodoList.tsx",
  "src/ui/TripDialogs.tsx",
  "src/ui/TripMap.tsx",
  "src/ui/TripPage.tsx",
  "src/ui/TripScreen.tsx",
  "src/ui/UpdateNotice.tsx",
  "src/ui/map-parts.tsx",
];

export default tseslint.config(
  // android/ is the native app, built by Gradle and holding no code these rules apply to.
  { ignores: ["dist", "tests/fixtures", "android"] },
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
  // The one question of the browser outside src/platform: a request to Drive that threw is "offline"
  // only if the browser says so at that moment, and the provider, which may not import platform,
  // tells the two apart as the failure happens.
  {
    files: ["src/providers/google-drive.ts"],
    rules: { "no-restricted-globals": ["error", ...restrictedGlobalsFor("providers").filter((g) => g.name !== "navigator")] },
  },
  // A later entry for no-restricted-syntax replaces an earlier one for the files both match, so each
  // entry below lists every selector its files need, the environment ones included. The domain and
  // the text files do not overlap.
  { files: ["src/**"], rules: { "no-restricted-syntax": ["error", ...envSyntax, clientIdSyntax] } },
  { files: ["src/domain/**"], rules: { "no-restricted-syntax": ["error", ...envSyntax, clientIdSyntax, ...impureSyntax] } },
  // Text people read uses short sentences, not semicolons. Beyond the screens and the ui helpers that
  // word it, that text is built in
  // the composition root and in the storage details an error shows.
  {
    files: ["src/ui/**/*.tsx", "src/ui/**/*.ts", "src/storage/trip-file.ts", "src/storage/trip-archive.ts"],
    rules: { "no-restricted-syntax": ["error", ...envSyntax, clientIdSyntax, ...uiTextSyntax] },
  },
  {
    files: ["src/ui/**/*.tsx", "src/ui/**/*.ts"],
    ignores: ["src/ui/words/**", ...TO_MOVE],
    rules: { "no-restricted-syntax": ["error", ...envSyntax, clientIdSyntax, ...uiTextSyntax, ...englishSyntax] },
  },
  // Where the client ID is declared and read.
  { files: ["src/build-constants.d.ts"], rules: { "no-restricted-syntax": ["error", ...envSyntax] } },
  { files: ["src/main.tsx"], rules: { "no-restricted-syntax": ["error", ...envSyntax, ...uiTextSyntax, ...englishSyntax] } },
  // The development server's specs go offline through goOffline (tests/e2e/map-helpers.ts), which
  // first lets the map fetch its worker: cut off before that, the map shows an error over the
  // screen. The built app's specs have it from the offline copy and may go offline at once.
  {
    files: ["tests/e2e/both-*.ts", "tests/e2e/one-*.ts", "tests/e2e/phone-*.ts", "tests/e2e/desktop-*.ts", "tests/e2e/*-shared.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='setOffline'][arguments.0.value=true]",
          message: "Go offline with goOffline(page, context) from tests/e2e/map-helpers.ts, which waits for the map's worker first.",
        },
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
