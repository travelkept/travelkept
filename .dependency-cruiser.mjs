// Module boundaries (spec/implementation-guidelines.md, "Structure"). Each `comment` is shown
// when the rule fails, so it says what to do instead.
export default {
  forbidden: [
    {
      name: "domain-is-pure",
      comment:
        "src/domain depends on nothing else in src. Pass what it needs (time, ids, data) in as arguments instead of importing storage, providers, platform or ui.",
      severity: "error",
      from: { path: "^src/domain/" },
      to: { path: "^src/", pathNot: "^src/domain/" },
    },
    {
      name: "platform-is-a-leaf",
      comment:
        "src/platform only answers what the current environment can do and depends on nothing else in src.",
      severity: "error",
      from: { path: "^src/platform/" },
      to: { path: "^src/", pathNot: "^src/platform/" },
    },
    {
      name: "storage-depends-only-on-domain",
      comment:
        "src/storage may import src/domain only. If it needs a provider or a capability, the composition root (src/main.tsx) passes it in.",
      severity: "error",
      from: { path: "^src/storage/" },
      to: { path: "^src/", pathNot: "^src/(storage|domain)/" },
    },
    {
      name: "providers-depend-only-on-domain",
      comment:
        "src/providers may import src/domain only. If it needs storage or a capability, the composition root (src/main.tsx) passes it in.",
      severity: "error",
      from: { path: "^src/providers/" },
      to: { path: "^src/", pathNot: "^src/(providers|domain)/" },
    },
    {
      name: "areas-expose-one-public-interface",
      comment:
        "Import another area through its index.ts, not its internals. If what you need is not exported, export it from that area's index.ts.",
      severity: "error",
      from: { path: "^src/([^/]+)/" },
      to: { path: "^src/[^/]+/", pathNot: ["^src/$1/", "^src/[^/]+/index\\.ts$"] },
    },
    {
      name: "entry-uses-public-interfaces",
      comment:
        "The composition root imports each area through its index.ts, not its internals.",
      severity: "error",
      from: { path: "^src/[^/]+$" },
      to: { path: "^src/[^/]+/", pathNot: "^src/[^/]+/index\\.ts$" },
    },
    {
      name: "no-circular",
      comment: "Circular imports hide the real dependency direction. Move the shared part down.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" },
  },
};
