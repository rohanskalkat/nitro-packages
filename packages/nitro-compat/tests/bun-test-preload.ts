// Registrations are unconditional: repository-wide test runs evaluate the
// preload once regardless of which package a test file belongs to, and the
// hybrid class names are namespaced, so registering for other packages is
// harmless.
const { registerHybridClassForTests, compatEventHarness } =
  await import("./nitro-test-runtime");

class TestHybridObject {}

registerHybridClassForTests("HybridObject", TestHybridObject);
registerHybridClassForTests("NitroModulesProxy", TestHybridObject);
registerHybridClassForTests("compat.Compat", compatEventHarness.native);

export {};
