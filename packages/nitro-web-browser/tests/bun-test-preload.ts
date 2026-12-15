import { mock } from "bun:test";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Registrations are unconditional: repository-wide test runs evaluate the
// preload once regardless of which package a test file belongs to, and the
// hybrid class names are namespaced, so registering for other packages is
// harmless.
const {
  hasHybridClassForTests,
  registerHybridClassForTests,
  sharedCompatHarness,
  webBrowserEventHarness,
} = await import("./nitro-test-runtime");
const packageRequire = createRequire(join(import.meta.dir, "../package.json"));
const rendererManifest = packageRequire.resolve(
  "nitro-ui-renderer/package.json",
);
const colorModule = await import(
  `file://${join(dirname(rendererManifest), "src/ColorValue.ts")}`
);

// The real nitro-ui-renderer barrel evaluates installGlobals.ts, which requires
// HermesInternal, so host tests get a functional stub instead. The stub keeps
// the exports packages actually consume working (processColor plus a recording
// registerView) so other packages' registration code stays testable instead of
// silently receiving an incomplete module.
mock.module("nitro-ui-renderer", () => ({
  processColor: colorModule.processColor,
  // Matches ViewPropSetters.ts: callable setters for the shared view props.
  viewPropsSetters: {
    layout: () => {},
    style: () => {},
    gestureRecognizers: () => {},
    isUserInteractionEnabled: () => {},
  },
  registerView: (type: string, factory: unknown, propSetters?: unknown) => {
    const views = (globalThis.__nitroTestViewRegistry ??= new Map());
    const existing = views.get(type);
    // The real registry preserves prior propSetters when none are passed.
    views.set(type, {
      type,
      factory,
      propSetters: propSetters ?? existing?.propSetters,
    });
    return type;
  },
}));

class TestHybridObject {}

registerHybridClassForTests("HybridObject", TestHybridObject);
registerHybridClassForTests("NitroModulesProxy", TestHybridObject);
registerHybridClassForTests("core.Platform", {
  OS: "android",
});
if (!hasHybridClassForTests("compat.Compat")) {
  registerHybridClassForTests("compat.Compat", sharedCompatHarness.native);
}
registerHybridClassForTests(
  "webbrowser.WebBrowser",
  webBrowserEventHarness.native,
);
