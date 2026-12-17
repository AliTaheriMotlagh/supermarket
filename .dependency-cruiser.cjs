// @ts-check
// Deep-module + layering enforcement. Run: npm run lint:boundaries
//
// Every folder in src/packages is a DEEP MODULE. Its PUBLIC SURFACE is its ENTRY POINTS: the files at
// the package root. Implementation lives in subfolders (lib/, migrations/, ...) and is private; tests
// live in tests/ and go through entry points too. See src/packages/README.md.

const R = 'src/packages';
const PACKAGE_INTERNALS = `^${R}/[^/]+/[^/]+/`;

// Layers (see docs/architecture.md)
const SHARED = '(iran|barcode|pricing|contracts)'; // pure TS, runs in browser and server
const SERVER =
  '(db|platform|settings|auth|accounting|catalog|parties|inventory|treasury|sales|purchasing|visitors|reports|moadian|cardreader|gateway|online|loyalty|system)';
const MODULES =
  '(settings|auth|accounting|catalog|parties|inventory|treasury|sales|purchasing|visitors|reports|moadian|cardreader|gateway|online|loyalty|system)';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'entrypoint-boundary-from-app',
      comment:
        "App code may import a package's entry points (its root files), never files inside its subfolders.",
      severity: 'error',
      from: { pathNot: `^${R}/` },
      to: { path: PACKAGE_INTERNALS },
    },
    {
      name: 'entrypoint-boundary-across-packages',
      comment:
        "A package's files import each other freely, but reach OTHER packages only through their entry points.",
      severity: 'error',
      from: { path: `^${R}/([^/]+)/`, pathNot: `^${R}/[^/]+/tests/` },
      to: { path: PACKAGE_INTERNALS, pathNot: `^${R}/$1/` },
    },
    {
      name: 'tests-through-entrypoints',
      comment:
        "A package's tests exercise packages through entry points only (their own tests/ fixtures are fine).",
      severity: 'error',
      from: { path: `^${R}/([^/]+)/tests/` },
      to: { path: PACKAGE_INTERNALS, pathNot: `^${R}/$1/tests/` },
    },
    {
      name: 'tests-folder-is-private',
      comment: 'A tests/ folder is reachable only from tests.',
      severity: 'error',
      from: { pathNot: `^${R}/[^/]+/tests/` },
      to: { path: `^${R}/[^/]+/tests/` },
    },
    {
      name: 'no-circular',
      comment: 'No dependency cycles.',
      severity: 'error',
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
    },
    // --- Layering ---------------------------------------------------------------------------
    {
      name: 'shared-packages-are-pure',
      comment: `${SHARED} run in the browser AND on the server: no server, UI or app imports, no Node built-ins.`,
      severity: 'error',
      from: { path: `^${R}/${SHARED}/` },
      to: { path: [`^src/(server|web)/`, `^${R}/(${SERVER.slice(1, -1)}|ui)/`] },
    },
    {
      name: 'shared-packages-no-node-builtins',
      severity: 'error',
      from: { path: `^${R}/${SHARED}/`, pathNot: '/tests/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'browser-code-stays-off-the-server',
      comment: 'The web app talks to the server over HTTP only (contracts are shared, services are not).',
      severity: 'error',
      from: { path: `^src/(web|packages/ui)/` },
      to: { path: [`^src/server/`, `^${R}/${SERVER}/`] },
    },
    {
      name: 'server-code-stays-off-the-browser',
      severity: 'error',
      from: { path: [`^src/server/`, `^${R}/${SERVER}/`] },
      to: { path: [`^src/web/`, `^${R}/ui/`] },
    },
    {
      name: 'foundation-below-modules',
      comment: 'db and platform are the foundation: business modules depend on them, never the reverse.',
      severity: 'error',
      from: { path: `^${R}/(db|platform)/` },
      to: { path: `^${R}/${MODULES}/` },
    },
    // --- The marketplace (src/market, docs/adr/0012) ------------------------------------------
    {
      name: 'marketplace-is-its-own-server',
      comment:
        "The marketplace shares only the protocol, Iranian helpers, errors and the gateway drivers with the store; it never reaches the store's data or modules.",
      severity: 'error',
      from: { path: '^src/market/' },
      to: {
        path: [`^src/(server|web)/`, `^${R}/`],
        pathNot: [`^${R}/${SHARED}/`, `^${R}/platform/errors\\.ts$`, `^${R}/gateway/drivers\\.ts$`],
      },
    },
    {
      name: 'store-never-imports-the-marketplace',
      comment:
        'Stores talk to the marketplace over HTTP only. The online module tests against the real marketplace, in memory.',
      severity: 'error',
      from: { pathNot: ['^src/market/', `^${R}/online/tests/`] },
      to: { path: '^src/market/' },
    },
    {
      name: 'only-system-wires-everything',
      comment: 'Business modules may not depend on the composition root.',
      severity: 'error',
      from: { path: `^${R}/${MODULES}/`, pathNot: [`^${R}/system/`, '/tests/'] },
      to: { path: `^${R}/system/` },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['node_modules', '\\.d\\.ts$'] },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.js', '.json'],
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types'],
    },
  },
};
