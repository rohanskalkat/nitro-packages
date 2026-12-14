import { describe, expect, it } from "nitro-ui-harness";
import { AppState, Linking } from "nitro-compat";

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

describe("nitro-compat native integration", () => {
  it("exposes AppState.isAvailable and reports the foregrounded app as active", () => {
    expect(AppState.isAvailable).toBe(true);
    expect(AppState.currentState).toBe("active");
  });

  it("keeps change and memoryWarning subscriptions registered without crashing", async () => {
    const states: string[] = [];
    let memoryWarnings = 0;
    const changeSub = AppState.addEventListener("change", (state) =>
      states.push(state),
    );
    const memorySub = AppState.addEventListener("memoryWarning", () => {
      memoryWarnings += 1;
    });
    await sleep(100);
    changeSub.remove();
    memorySub.remove();
    expect(Array.isArray(states)).toBe(true);
    expect(memoryWarnings).toBe(0);
  });

  it("resolves no initial URL when launched normally", async () => {
    await expect(Linking.getInitialURL()).resolves.toBeNull();
  });

  it("answers canOpenURL for registered, uppercase, empty, invalid, and unknown schemes", async () => {
    await expect(Linking.canOpenURL("https://example.com")).resolves.toBe(true);
    await expect(Linking.canOpenURL("HTTPS://example.com")).resolves.toBe(true);
    await expect(Linking.canOpenURL("nitrocompat://test")).resolves.toBe(true);
    await expect(Linking.canOpenURL("")).resolves.toBe(false);
    await expect(Linking.canOpenURL("   ")).resolves.toBe(false);
    await expect(Linking.canOpenURL("not-a-url")).resolves.toBe(false);
    await expect(
      Linking.canOpenURL("definitely-not-a-real-scheme-xyz://"),
    ).resolves.toBe(false);
  });

  it("rejects empty and scheme-less URLs in openURL", async () => {
    await expect(Linking.openURL("")).rejects.toThrow();
    await expect(Linking.openURL("   ")).rejects.toThrow();
    await expect(Linking.openURL("not-a-url")).rejects.toThrow();
  });

  it("keeps url subscriptions registered without crashing", async () => {
    const urls: string[] = [];
    const subscription = Linking.addEventListener("url", ({ url }) =>
      urls.push(url),
    );
    await sleep(100);
    subscription.remove();
    expect(Array.isArray(urls)).toBe(true);
  });
});
