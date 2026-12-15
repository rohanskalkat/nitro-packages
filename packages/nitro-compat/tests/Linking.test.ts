import { describe, expect, it } from "bun:test";
import { compatEventHarness, resetCompatHarness } from "./nitro-test-runtime";

function emitUrl(url: string) {
  for (const entry of [...compatEventHarness.urlListeners])
    entry.listener({ url });
}

describe("Linking facade", () => {
  it("resolves the initial URL or null and propagates native errors", async () => {
    resetCompatHarness();
    const { Linking } = await import("../src/Linking");
    expect(await Linking.getInitialURL()).toBeNull();
    compatEventHarness.initialUrl = "example://auth?token=1";
    expect(await Linking.getInitialURL()).toBe("example://auth?token=1");
    compatEventHarness.initialUrlError = new Error("initial url failed");
    await expect(Linking.getInitialURL()).rejects.toThrow("initial url failed");
  });

  it("forwards url events in order until idempotent removal", async () => {
    resetCompatHarness();
    const { Linking } = await import("../src/Linking");
    const urls: string[] = [];
    const first = Linking.addEventListener("url", (event) =>
      urls.push(`1:${event.url}`),
    );
    const second = Linking.addEventListener("url", (event) =>
      urls.push(`2:${event.url}`),
    );
    emitUrl("example://a");
    expect(urls).toEqual(["1:example://a", "2:example://a"]);
    first.remove();
    first.remove();
    emitUrl("example://b");
    expect(urls).toEqual(["1:example://a", "2:example://a", "2:example://b"]);
    second.remove();
    emitUrl("example://c");
    expect(urls).toEqual(["1:example://a", "2:example://a", "2:example://b"]);
  });

  it("tracks duplicate url callback registrations as independent subscriptions", async () => {
    resetCompatHarness();
    const { Linking } = await import("../src/Linking");
    const urls: string[] = [];
    const onUrl = (event: { url: string }) => {
      urls.push(event.url);
    };
    const first = Linking.addEventListener("url", onUrl);
    const second = Linking.addEventListener("url", onUrl);
    emitUrl("example://first");
    expect(urls).toEqual(["example://first", "example://first"]);
    first.remove();
    emitUrl("example://second");
    expect(urls).toEqual([
      "example://first",
      "example://first",
      "example://second",
    ]);
    second.remove();
    emitUrl("example://third");
    expect(urls).toEqual([
      "example://first",
      "example://first",
      "example://second",
    ]);
  });

  it("delegates openURL, canOpenURL, and openSettings and propagates errors", async () => {
    resetCompatHarness();
    const { Linking } = await import("../src/Linking");
    compatEventHarness.canOpenUrlHandler = (url) => url.startsWith("https://");
    await Linking.openURL("https://example.com");
    await Linking.openSettings();
    expect(compatEventHarness.openedUrls).toEqual(["https://example.com"]);
    expect(compatEventHarness.openSettingsCalls).toBe(1);
    expect(await Linking.canOpenURL("https://example.com")).toBe(true);
    expect(await Linking.canOpenURL("unknown://app")).toBe(false);

    compatEventHarness.openUrlError = new Error("cannot open url");
    await expect(Linking.openURL("bad://url")).rejects.toThrow(
      "cannot open url",
    );

    compatEventHarness.openSettingsError = new Error("cannot open settings");
    await expect(Linking.openSettings()).rejects.toThrow(
      "cannot open settings",
    );
  });

  it("rejects unsupported event types", async () => {
    const { Linking } = await import("../src/Linking");
    expect(() =>
      Reflect.apply(Linking.addEventListener, Linking, ["deepLink", () => {}]),
    ).toThrow(TypeError);
  });
});
