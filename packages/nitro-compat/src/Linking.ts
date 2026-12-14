import { NativeCompat } from "./native";
import type { ListenerSubscription } from "./ListenerSubscription";

export interface LinkingUrlEvent {
  url: string;
}

/**
 * React Native `Linking` compatibility subset: incoming URL events, initial
 * (cold-start) URL retrieval, settings navigation, and outbound URL opening.
 */
export const Linking = {
  addEventListener(
    type: "url",
    listener: (event: LinkingUrlEvent) => void,
  ): ListenerSubscription {
    if (type !== "url")
      throw new TypeError(`Unsupported Linking event: ${type}`);
    return NativeCompat.addOnUrlListener(listener);
  },

  async getInitialURL(): Promise<string | null> {
    return (await NativeCompat.getInitialURL()) ?? null;
  },

  openURL(url: string): Promise<void> {
    return NativeCompat.openURL(url);
  },

  canOpenURL(url: string): Promise<boolean> {
    return NativeCompat.canOpenURL(url);
  },

  openSettings(): Promise<void> {
    return NativeCompat.openSettings();
  },
};
