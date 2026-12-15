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

mock.module("nitro-ui-renderer", () => ({
  processColor: colorModule.processColor,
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
