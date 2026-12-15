import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  coolDownAsync,
  dismissAuthSession,
  dismissBrowser,
  getCustomTabsSupportingBrowsersAsync,
  mayInitWithUrlAsync,
  openAuthSessionAsync,
  openBrowserAsync,
  warmUpAsync,
} from "nitro-web-browser";
import { AppState, Linking } from "nitro-compat";
import {
  addNetworkStateListener,
  getIpAddressAsync,
  getNetworkStateAsync,
  isAirplaneModeEnabledAsync,
  useNetworkState,
  type NetworkState,
} from "nitro-network-info";
import { Platform } from "nitro-ui-core";
import { WebView, type WebViewRef } from "@rohanskalkat/nitro-webview";
import {
  defineTask,
  executeTaskAsync,
  getRegisteredTasksAsync,
  isAvailableAsync,
  isTaskRegisteredAsync,
  registerTaskAsync,
  unregisterAllTasksAsync,
  type TaskManagerTask,
} from "nitro-task-manager";
import {
  hasAction,
  isAvailableAsync as isStoreReviewAvailableAsync,
  openStorePage,
  requestReview,
  storeUrl,
  type StorePageOptions,
} from "nitro-store-review";
import {
  LiquidGlassContainerView,
  LiquidGlassView,
  isLiquidGlassSupported,
} from "nitro-ui-glass";
import {
  createStackNavigator,
  NavigationContainer,
  useNavigation,
} from "nitro-ui-navigation";
import type { StackNavigationProp } from "nitro-ui-navigation";
import {
  Application,
  Image,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  TextInput,
  useColorScheme,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
} from "nitro-ui-renderer";
import logo from "./assets/logo.svg";

type RootStackParamList = {
  Packages: undefined;
  Compat: undefined;
  WebBrowser: undefined;
  NetworkInfo: undefined;
  WebView: undefined;
  TaskManager: undefined;
  StoreReview: undefined;
};

type RootNavigationProp = StackNavigationProp<RootStackParamList>;

interface PackageCatalogItem {
  id:
    | "nitro-compat"
    | "nitro-web-browser"
    | "nitro-network-info"
    | "@rohanskalkat/nitro-webview"
    | "nitro-task-manager"
    | "nitro-store-review";
  route:
    | "Compat"
    | "WebBrowser"
    | "NetworkInfo"
    | "WebView"
    | "TaskManager"
    | "StoreReview";
  title: string;
  subtitle: string;
  badges: readonly string[];
  accentLight: number;
  accentDark: number;
}

const PACKAGES: readonly PackageCatalogItem[] = [
  {
    id: "nitro-compat",
    route: "Compat",
    title: "Compatibility Primitives",
    subtitle:
      "AppState lifecycle events, memory pressure notifications, deep linking, and system settings.",
    badges: ["AppState", "Linking", "Open Settings"],
    accentLight: 0x007affff,
    accentDark: 0x0a84ffff,
  },
  {
    id: "nitro-web-browser",
    route: "WebBrowser",
    title: "System Browser & Auth",
    subtitle:
      "In-app SFSafariViewController / Custom Tabs sessions and OAuth web authentication flows.",
    badges: ["Browser", "AuthSession", "Custom Tabs"],
    accentLight: 0x6750a4ff,
    accentDark: 0xd0bcffff,
  },
  {
    id: "nitro-network-info",
    route: "NetworkInfo",
    title: "Network State",
    subtitle:
      "Connectivity type, reachability, IP address, and live network change events.",
    badges: ["NetworkState", "Listener", "Airplane Mode"],
    accentLight: 0x2e7d32ff,
    accentDark: 0x69f0aeff,
  },
  {
    id: "@rohanskalkat/nitro-webview",
    route: "WebView",
    title: "WebView",
    subtitle:
      "Embedded WKWebView / android.webkit.WebView with navigation events and JavaScript evaluation.",
    badges: ["Navigation", "HTML", "evaluateJavaScript"],
    accentLight: 0x006874ff,
    accentDark: 0x4fd8ebff,
  },
  {
    id: "nitro-task-manager",
    route: "TaskManager",
    title: "Task Manager",
    subtitle:
      "Persistent background task registry and execution dispatch for producers and executors.",
    badges: ["defineTask", "Registry", "executeTask"],
    accentLight: 0xe65100ff,
    accentDark: 0xffb74dff,
  },
  {
    id: "nitro-store-review",
    route: "StoreReview",
    title: "Store Review",
    subtitle: "Native review prompts and platform store listing links.",
    badges: ["Review Prompt", "Store Page"],
    accentLight: 0xbf360cff,
    accentDark: 0xffab91ff,
  },
];

const Stack = createStackNavigator<RootStackParamList>();

interface ThemePalette {
  useLiquidGlass: boolean;
  canvas: number;
  card: number;
  cardBorder: number;
  tonalSurface: number;
  onTonalSurface: number;
  primary: number;
  onPrimary: number;
  badgeBg: number;
  badgeText: number;
  text: number;
  textSecondary: number;
  inputBg: number;
  inputBorder: number;
}

function useThemePalette(): ThemePalette {
  const dark = useColorScheme() === "dark";
  if (Platform.OS === "ios") {
    return {
      useLiquidGlass: isLiquidGlassSupported,
      canvas: dark ? 0x000000ff : 0xf2f2f7ff,
      card: dark ? 0x1c1c1eff : 0xffffffff,
      cardBorder: dark ? 0x38383aff : 0xd1d1d6ff,
      tonalSurface: dark ? 0x2c2c2eff : 0xe5e5eaff,
      onTonalSurface: dark ? 0xffffffff : 0x1c1c1eff,
      primary: dark ? 0x0a84ffff : 0x007affff,
      onPrimary: 0xffffffff,
      badgeBg: dark ? 0x0a84ff2e : 0x007aff1a,
      badgeText: dark ? 0x64b5ffff : 0x005ec4ff,
      text: dark ? 0xffffffff : 0x000000ff,
      textSecondary: dark ? 0x98989fff : 0x6e6e73ff,
      inputBg: dark ? 0x1c1c1eff : 0xffffffff,
      inputBorder: dark ? 0x3a3a3cff : 0xc7c7ccff,
    };
  }
  return {
    useLiquidGlass: false,
    canvas: dark ? 0x141218ff : 0xfef7ffff,
    card: dark ? 0x211f26ff : 0xf3edf7ff,
    cardBorder: dark ? 0x49454fff : 0xcac4d0ff,
    tonalSurface: dark ? 0x4a4458ff : 0xe8def8ff,
    onTonalSurface: dark ? 0xe8def8ff : 0x1d192bff,
    primary: dark ? 0xd0bcffff : 0x6750a4ff,
    onPrimary: dark ? 0x381e72ff : 0xffffffff,
    badgeBg: dark ? 0x4f378bff : 0xeaddffff,
    badgeText: dark ? 0xeaddffff : 0x21005dff,
    text: dark ? 0xe6e0e9ff : 0x1d1b20ff,
    textSecondary: dark ? 0xcac4d0ff : 0x49454fff,
    // HybridTextInput renders black text, so keep the input background light in dark mode.
    inputBg: 0xffffffff,
    inputBorder: dark ? 0x938f99ff : 0x79747eff,
  };
}

function useTapGestures(
  onPress: () => Promise<void> | void,
): TapGestureRecognizer[] {
  const latestOnPress = useRef(onPress);
  latestOnPress.current = onPress;
  const gesture = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      void latestOnPress.current();
    };
    return recognizer;
  }, []);
  useEffect(() => {
    return () => {
      gesture.dispose();
    };
  }, [gesture]);
  return useMemo(() => [gesture], [gesture]);
}

function useStatusRunner(initialStatus = "Ready") {
  const [status, setStatus] = useState(initialStatus);
  const inFlightRef = useRef(false);
  const runAction = useCallback(
    (name: string, action: () => Promise<unknown>) => {
      return async () => {
        if (inFlightRef.current) return;
        inFlightRef.current = true;
        setStatus(`${name}: running`);
        try {
          const result = await action();
          setStatus(
            result === undefined
              ? `${name}: ok`
              : `${name}: ${JSON.stringify(result)}`,
          );
        } catch (error) {
          setStatus(
            `${name}: ${error instanceof Error ? error.message : String(error)}`,
          );
        } finally {
          inFlightRef.current = false;
        }
      };
    },
    [],
  );
  return { status, runAction };
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function CardContent({
  children,
  gestures,
  interactive,
}: {
  children: ReactNode;
  gestures?: TapGestureRecognizer[];
  interactive: boolean;
}) {
  const theme = useThemePalette();
  const cardLayout = { padding: 16, gap: 10 };

  if (theme.useLiquidGlass) {
    return (
      <LiquidGlassView
        effect="regular"
        interactive={interactive}
        gestureRecognizers={gestures}
        style={{ cornerRadius: 20, cornerCurve: "continuous" }}
        layout={cardLayout}
      >
        {children}
      </LiquidGlassView>
    );
  }

  return (
    <View
      gestureRecognizers={gestures}
      style={{
        background: theme.card,
        borderColor: theme.cardBorder,
        cornerRadius: 20,
        cornerCurve: "continuous",
        boxShadow:
          Platform.OS === "android" && Application.supportsShadows
            ? [{ offsetX: 0, offsetY: 2, blurRadius: 8, color: 0x00000018 }]
            : undefined,
      }}
      layout={{ ...cardLayout, borderWidth: 1 }}
    >
      {children}
    </View>
  );
}

function PressableCard({
  children,
  onPress,
}: {
  children: ReactNode;
  onPress: () => Promise<void> | void;
}) {
  const gestures = useTapGestures(onPress);
  return (
    <CardContent interactive gestures={gestures}>
      {children}
    </CardContent>
  );
}

function SurfaceCard({
  children,
  onPress,
}: {
  children: ReactNode;
  onPress?: () => Promise<void> | void;
}) {
  if (onPress !== undefined) {
    return <PressableCard onPress={onPress}>{children}</PressableCard>;
  }
  return <CardContent interactive={false}>{children}</CardContent>;
}

function SurfaceGroup({
  children,
  gap = 12,
}: {
  children: ReactNode;
  gap?: number;
}) {
  const theme = useThemePalette();
  if (theme.useLiquidGlass) {
    return (
      <LiquidGlassContainerView spacing={gap} layout={{ gap }}>
        {children}
      </LiquidGlassContainerView>
    );
  }
  return <View layout={{ gap }}>{children}</View>;
}

function ActionButton({
  label,
  variant = "primary",
  onPress,
}: {
  label: string;
  variant?: "primary" | "tonal";
  onPress: () => Promise<void> | void;
}) {
  const theme = useThemePalette();
  const gestures = useTapGestures(onPress);
  const background = variant === "primary" ? theme.primary : theme.tonalSurface;
  const labelColor =
    variant === "primary" ? theme.onPrimary : theme.onTonalSurface;

  return (
    <View
      gestureRecognizers={gestures}
      style={{
        background,
        cornerRadius: 999,
        cornerCurve: "continuous",
      }}
      layout={{
        paddingVertical: 11,
        paddingHorizontal: 16,
        alignItems: "center",
      }}
    >
      <Text
        color={labelColor}
        fontSize={14}
        fontWeight="semibold"
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
    </View>
  );
}

function Chip({ label }: { label: string }) {
  const theme = useThemePalette();
  return (
    <View
      style={{
        background: theme.badgeBg,
        cornerRadius: 999,
        cornerCurve: "continuous",
      }}
      layout={{ paddingVertical: 4, paddingHorizontal: 10 }}
    >
      <Text
        color={theme.badgeText}
        fontSize={12}
        fontWeight="medium"
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
    </View>
  );
}

function ButtonRow({ children }: { children: ReactNode }) {
  return (
    <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {children}
    </View>
  );
}

function Field({
  label,
  defaultValue,
  onChange,
}: {
  label: string;
  defaultValue: string;
  onChange: (value: string) => void;
}) {
  const theme = useThemePalette();
  return (
    <View layout={{ gap: 6 }}>
      <Text
        color={theme.textSecondary}
        fontSize={13}
        fontWeight="medium"
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
      <TextInput
        defaultValue={defaultValue}
        onTextChanged={(change) => onChange(change.text)}
        style={{
          background: theme.inputBg,
          borderColor: theme.inputBorder,
          cornerRadius: 12,
          cornerCurve: "continuous",
        }}
        layout={{ borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 }}
      />
    </View>
  );
}

function KeyValueRow({ label, value }: { label: string; value: string }) {
  const theme = useThemePalette();
  return (
    <View layout={{ gap: 2 }}>
      <Text
        fontSize={12}
        fontWeight="medium"
        color={theme.textSecondary}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
      <Text fontSize={14} color={theme.text} iosRenderer="label">
        {value}
      </Text>
    </View>
  );
}

function ScreenContainer({ children }: { children: ReactNode }) {
  const theme = useThemePalette();
  const insets = useSafeAreaInsets();
  const keyboardInset = useKeyboardInset();
  const useAutomaticInsets = Platform.OS === "ios";
  const baseBottomPadding = useAutomaticInsets ? 24 : insets.bottom + 24;

  return (
    <ScrollView
      style={{ background: theme.canvas }}
      layout={{ flex: 1 }}
      contentInsetAdjustmentBehavior={
        useAutomaticInsets ? "automatic" : "never"
      }
    >
      <ScrollViewContent>
        <View
          layout={{
            paddingTop: 16,
            paddingHorizontal: 16,
            paddingBottom: Math.max(baseBottomPadding, keyboardInset + 16),
            gap: 16,
          }}
        >
          {children}
        </View>
      </ScrollViewContent>
    </ScrollView>
  );
}

function PackagesScreen() {
  const theme = useThemePalette();
  const navigation = useNavigation<RootNavigationProp>();
  const dark = useColorScheme() === "dark";

  return (
    <ScreenContainer>
      <SurfaceCard>
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Image
            image={logo}
            resizeMode="contain"
            layout={{ width: 64, height: 32 }}
          />
          <View layout={{ flex: 1, gap: 2 }}>
            <Text
              fontSize={20}
              fontWeight="bold"
              color={theme.text}
              numberOfLines={1}
              iosRenderer="core-text"
            >
              Nitro Packages
            </Text>
            <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
              {`Select a package to test native capabilities (${Platform.OS})`}
            </Text>
          </View>
        </View>
      </SurfaceCard>

      <SurfaceGroup>
        {PACKAGES.map((pkg) => (
          <SurfaceCard
            key={pkg.id}
            onPress={() => navigation.navigate(pkg.route)}
          >
            <View
              layout={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <View layout={{ gap: 2, flex: 1 }}>
                <Text
                  fontSize={13}
                  fontWeight="semibold"
                  color={dark ? pkg.accentDark : pkg.accentLight}
                  numberOfLines={1}
                  iosRenderer="core-text"
                >
                  {pkg.id}
                </Text>
                <Text
                  fontSize={18}
                  fontWeight="bold"
                  color={theme.text}
                  numberOfLines={1}
                  iosRenderer="core-text"
                >
                  {pkg.title}
                </Text>
              </View>
              <Text
                fontSize={22}
                fontWeight="semibold"
                color={theme.textSecondary}
                numberOfLines={1}
                iosRenderer="core-text"
              >
                {"›"}
              </Text>
            </View>
            <Text fontSize={14} color={theme.textSecondary} iosRenderer="label">
              {pkg.subtitle}
            </Text>
            <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {pkg.badges.map((badge) => (
                <Chip key={badge} label={badge} />
              ))}
            </View>
          </SurfaceCard>
        ))}
      </SurfaceGroup>
    </ScreenContainer>
  );
}

function CompatScreen() {
  const theme = useThemePalette();
  const [appState, setAppState] = useState<string | null>(
    AppState.currentState,
  );
  const [stateEvents, setStateEvents] = useState<string[]>([]);
  const [memoryWarnings, setMemoryWarnings] = useState<number>(0);
  const [initialUrl, setInitialUrl] = useState<string>("loading");
  const [links, setLinks] = useState<string[]>([]);
  const [canOpenResults, setCanOpenResults] = useState<string>("loading");
  const { status: actionStatus, runAction } = useStatusRunner();

  const refreshQueries = useCallback(async () => {
    const [initial, httpsResult, upperHttpsResult, unknownResult] =
      await Promise.all([
        Linking.getInitialURL(),
        Linking.canOpenURL("https://example.com"),
        Linking.canOpenURL("HTTPS://example.com"),
        Linking.canOpenURL("definitely-not-a-real-scheme-xyz://"),
      ]);
    setInitialUrl(initial ?? "null");
    setCanOpenResults(
      `https=${String(httpsResult)} | HTTPS=${String(upperHttpsResult)} | unknown=${String(unknownResult)}`,
    );
  }, []);

  useEffect(() => {
    const stateSub = AppState.addEventListener("change", (state) => {
      setAppState(state);
      setStateEvents((prev) => [...prev.slice(-9), state]);
    });
    const memorySub = AppState.addEventListener("memoryWarning", () => {
      setMemoryWarnings((count) => count + 1);
    });
    const linkSub = Linking.addEventListener("url", ({ url }) => {
      setLinks((prev) => [...prev.slice(-5), url]);
    });
    refreshQueries().catch((error: unknown) => {
      setCanOpenResults(error instanceof Error ? error.message : String(error));
    });
    return () => {
      stateSub.remove();
      memorySub.remove();
      linkSub.remove();
    };
  }, [refreshQueries]);

  return (
    <ScreenContainer>
      <SurfaceGroup>
        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            AppState
          </Text>
          <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Chip label={`isAvailable: ${String(AppState.isAvailable)}`} />
            <Chip label={`currentState: ${appState ?? "null"}`} />
          </View>
          <KeyValueRow
            label="state events"
            value={stateEvents.join(" -> ") || "none"}
          />
          <KeyValueRow label="memory warnings" value={String(memoryWarnings)} />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Linking
          </Text>
          <KeyValueRow label="initialURL" value={initialUrl} />
          <KeyValueRow label="canOpenURL" value={canOpenResults} />
          <KeyValueRow
            label="link events"
            value={links.join(" | ") || "none"}
          />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Actions
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            {actionStatus}
          </Text>
          <ButtonRow>
            <ActionButton
              label="Open https://example.com"
              onPress={runAction("openURL", () =>
                Linking.openURL("https://example.com"),
              )}
            />
            <ActionButton
              label="Open Settings"
              variant="tonal"
              onPress={runAction("openSettings", () => Linking.openSettings())}
            />
            <ActionButton
              label="Refresh queries"
              variant="tonal"
              onPress={runAction("refresh", refreshQueries)}
            />
          </ButtonRow>
        </SurfaceCard>
      </SurfaceGroup>
    </ScreenContainer>
  );
}

function WebBrowserScreen() {
  const theme = useThemePalette();
  const [browserUrl, setBrowserUrl] = useState("https://nitro-ui.com");
  const [authUrl, setAuthUrl] = useState("https://example.com");
  const [redirectUrl, setRedirectUrl] = useState("nitroexample://auth");
  const { status, runAction } = useStatusRunner();

  const openThenDismissBrowser = useCallback(async () => {
    let settled = false;
    const open = openBrowserAsync(browserUrl).finally(() => {
      settled = true;
    });
    void open.catch(() => {});
    await sleep(1500);
    if (settled) return await open;
    const dismissal = await dismissBrowser();
    return { open: await open, dismissal };
  }, [browserUrl]);

  const openThenDismissAuth = useCallback(async () => {
    let settled = false;
    const open = openAuthSessionAsync(authUrl, redirectUrl, {
      preferEphemeralSession: true,
    }).finally(() => {
      settled = true;
    });
    void open.catch(() => {});
    await sleep(1500);
    if (settled) return await open;
    dismissAuthSession();
    return await open;
  }, [authUrl, redirectUrl]);

  return (
    <ScreenContainer>
      <SurfaceGroup>
        <SurfaceCard>
          <Text
            fontSize={12}
            fontWeight="medium"
            color={theme.textSecondary}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Status
          </Text>
          <Text color={theme.text} fontSize={13} iosRenderer="label">
            {status}
          </Text>
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Browser session
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            Open the URL and close the system browser yourself to test
            cancellation. On iOS, auto-dismiss verifies programmatic dismissal.
          </Text>
          <Field
            label="Browser URL"
            defaultValue={browserUrl}
            onChange={setBrowserUrl}
          />
          <ButtonRow>
            <ActionButton
              label="Open browser"
              onPress={runAction("openBrowser", () =>
                openBrowserAsync(browserUrl),
              )}
            />
            {Platform.OS === "ios" && (
              <ActionButton
                label="Open + auto-dismiss"
                variant="tonal"
                onPress={runAction(
                  "openThenDismissBrowser",
                  openThenDismissBrowser,
                )}
              />
            )}
          </ButtonRow>
        </SurfaceCard>

        {Platform.OS === "android" && (
          <SurfaceCard>
            <Text
              fontSize={17}
              fontWeight="bold"
              color={theme.text}
              numberOfLines={1}
              iosRenderer="core-text"
            >
              Custom Tabs service
            </Text>
            <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
              Prewarm browser services, hint likely URLs, or list packages
              supporting Custom Tabs.
            </Text>
            <ButtonRow>
              <ActionButton
                label="Warm up"
                onPress={runAction("warmUp", () => warmUpAsync())}
              />
              <ActionButton
                label="Preload URL"
                variant="tonal"
                onPress={runAction("mayInitWithUrl", () =>
                  mayInitWithUrlAsync(browserUrl),
                )}
              />
              <ActionButton
                label="Cool down"
                variant="tonal"
                onPress={runAction("coolDown", () => coolDownAsync())}
              />
              <ActionButton
                label="List browsers"
                variant="tonal"
                onPress={runAction("browserPackages", () =>
                  getCustomTabsSupportingBrowsersAsync(),
                )}
              />
            </ButtonRow>
          </SurfaceCard>
        )}

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Authentication session
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            Open an auth URL and close it yourself, or test redirect completion
            using the redirect scheme.
          </Text>
          <Field
            label="Auth URL"
            defaultValue={authUrl}
            onChange={setAuthUrl}
          />
          <Field
            label="Redirect URL"
            defaultValue={redirectUrl}
            onChange={setRedirectUrl}
          />
          <ButtonRow>
            <ActionButton
              label="Open auth session"
              onPress={runAction("openAuthSession", () =>
                openAuthSessionAsync(authUrl, redirectUrl),
              )}
            />
            {Platform.OS === "ios" && (
              <ActionButton
                label="Open ephemeral + auto-dismiss"
                variant="tonal"
                onPress={runAction("openThenDismissAuth", openThenDismissAuth)}
              />
            )}
          </ButtonRow>
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Platform behavior
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            {Platform.OS === "android"
              ? "On Android, openBrowserAsync resolves as opened after the Custom Tab launches. dismissBrowser is unsupported because Custom Tabs cannot be closed programmatically."
              : "On iOS, user-closing Safari resolves as cancel and programmatic dismissal resolves as dismiss. Custom Tabs service APIs are Android-only compatibility no-ops."}
          </Text>
        </SurfaceCard>
      </SurfaceGroup>
    </ScreenContainer>
  );
}

function formatNetworkState(state: NetworkState): string {
  return `type=${state.type ?? "?"} | connected=${String(state.isConnected)} | reachable=${String(state.isInternetReachable)}`;
}

function StoreReviewScreen() {
  const theme = useThemePalette();
  const [appStoreId, setAppStoreId] = useState("");
  const [androidPackageName, setAndroidPackageName] = useState("");
  const [availability, setAvailability] = useState("loading");
  const [actionAvailability, setActionAvailability] = useState("loading");
  const { status: actionStatus, runAction } = useStatusRunner();

  const options = useMemo<StorePageOptions>(() => {
    return {
      appStoreId: appStoreId.trim() || undefined,
      androidPackageName: androidPackageName.trim() || undefined,
    };
  }, [appStoreId, androidPackageName]);

  const refreshQueries = useCallback(async () => {
    const [available, actionable] = await Promise.all([
      isStoreReviewAvailableAsync(),
      hasAction(options),
    ]);
    setAvailability(String(available));
    setActionAvailability(String(actionable));
  }, [options]);

  useEffect(() => {
    refreshQueries().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      setAvailability(message);
      setActionAvailability(message);
    });
  }, [refreshQueries]);

  return (
    <ScreenContainer>
      <SurfaceGroup>
        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Availability
          </Text>
          <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Chip label={`review flow: ${availability}`} />
            <Chip label={`has action: ${actionAvailability}`} />
          </View>
          <KeyValueRow label="store URL" value={storeUrl(options) ?? "none"} />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Store identifiers
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            Apple platforms need a numeric App Store item ID. Android defaults to this app's package name.
          </Text>
          <Field label="App Store item ID" defaultValue={appStoreId} onChange={setAppStoreId} />
          <Field
            label="Android package name"
            defaultValue={androidPackageName}
            onChange={setAndroidPackageName}
          />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Actions
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            {actionStatus}
          </Text>
          <ButtonRow>
            <ActionButton label="Refresh" onPress={runAction("refresh", refreshQueries)} />
            <ActionButton
              label="Request review"
              variant="tonal"
              onPress={runAction("requestReview", () => requestReview())}
            />
            <ActionButton
              label="Open store page"
              variant="tonal"
              onPress={runAction("openStorePage", () => openStorePage(options))}
            />
          </ButtonRow>
        </SurfaceCard>
      </SurfaceGroup>
    </ScreenContainer>
  );
}

function NetworkInfoScreen() {
  const theme = useThemePalette();
  const liveState = useNetworkState();
  const [stateEvents, setStateEvents] = useState<string[]>([]);
  const { status: actionStatus, runAction } = useStatusRunner();

  useEffect(() => {
    const unsubscribe = addNetworkStateListener((state) => {
      setStateEvents((prev) => [...prev.slice(-4), formatNetworkState(state)]);
    });
    return unsubscribe;
  }, []);

  return (
    <ScreenContainer>
      <SurfaceGroup>
        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Current state
          </Text>
          <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Chip label={`type: ${liveState.type ?? "?"}`} />
            <Chip label={`connected: ${String(liveState.isConnected)}`} />
            <Chip
              label={`reachable: ${String(liveState.isInternetReachable)}`}
            />
          </View>
          <KeyValueRow
            label="live state"
            value={formatNetworkState(liveState)}
          />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Events
          </Text>
          <KeyValueRow
            label="state changes"
            value={
              stateEvents.join("\n") ||
              "none yet — toggle Wi-Fi or airplane mode"
            }
          />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Actions
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            {actionStatus}
          </Text>
          <ButtonRow>
            <ActionButton
              label="Refresh state"
              onPress={runAction("getNetworkState", () =>
                getNetworkStateAsync(),
              )}
            />
            <ActionButton
              label="Get IP address"
              variant="tonal"
              onPress={runAction("getIpAddress", () => getIpAddressAsync())}
            />
            {Platform.OS === "android" && (
              <ActionButton
                label="Airplane mode?"
                variant="tonal"
                onPress={runAction("isAirplaneModeEnabled", () =>
                  isAirplaneModeEnabledAsync(),
                )}
              />
            )}
          </ButtonRow>
        </SurfaceCard>
      </SurfaceGroup>
    </ScreenContainer>
  );
}

function WebViewScreen() {
  const theme = useThemePalette();
  const webView = useRef<WebViewRef>(null);
  const [source, setSource] = useState<"uri" | "html">("uri");
  const [navState, setNavState] = useState("idle");
  const [lastError, setLastError] = useState("");
  const { status: actionStatus, runAction } = useStatusRunner();

  return (
    <ScreenContainer>
      <SurfaceGroup>
        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Preview
          </Text>
          <WebView
            ref={webView}
            {...(source === "uri"
              ? { uri: "https://example.com" }
              : {
                  html: "<html><head><title>nitro html</title></head><body><h1>Loaded from html prop</h1></body></html>",
                })}
            layout={{ height: 320 }}
            onLoadStart={() => setLastError("")}
            onNavigationStateChange={(state) => {
              setNavState(
                `url=${state.url || "(none)"}\nloading=${state.loading} canGoBack=${state.canGoBack} title=${state.title || "(none)"}`,
              );
            }}
            onError={(error) =>
              setLastError(`${error.kind} ${error.code}: ${error.description}`)
            }
          />
          <KeyValueRow label="navigation" value={navState} />
          {lastError !== "" && (
            <KeyValueRow label="last error" value={lastError} />
          )}
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Actions
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            {actionStatus}
          </Text>
          <ButtonRow>
            <ActionButton label="Load URL" onPress={() => setSource("uri")} />
            <ActionButton
              label="Load HTML"
              variant="tonal"
              onPress={() => setSource("html")}
            />
            <ActionButton
              label="Back"
              variant="tonal"
              onPress={() => webView.current?.goBack()}
            />
            <ActionButton
              label="Forward"
              variant="tonal"
              onPress={() => webView.current?.goForward()}
            />
            <ActionButton
              label="Reload"
              variant="tonal"
              onPress={() => webView.current?.reload()}
            />
            <ActionButton
              label="Stop"
              variant="tonal"
              onPress={() => webView.current?.stopLoading()}
            />
            <ActionButton
              label="Evaluate document.title"
              onPress={runAction("evaluateJavaScript", async () => {
                const json =
                  await webView.current?.evaluateJavaScript("document.title");
                return json == null ? "" : JSON.parse(json);
              })}
            />
          </ButtonRow>
        </SurfaceCard>
      </SurfaceGroup>
    </ScreenContainer>
  );
}

const DEMO_TASK_NAME = "example-demo-task";
const taskExecutionsLog: string[] = [];

defineTask(DEMO_TASK_NAME, (body) => {
  taskExecutionsLog.push(
    `${new Date().toISOString().slice(11, 19)} data=${JSON.stringify(body.data)} error=${body.error?.message ?? "none"}`,
  );
  if (taskExecutionsLog.length > 20)
    taskExecutionsLog.splice(0, taskExecutionsLog.length - 20);
});

function TaskManagerScreen() {
  const theme = useThemePalette();
  const [tasks, setTasks] = useState<TaskManagerTask[]>([]);
  const [executions, setExecutions] = useState<string[]>([]);
  const { status: actionStatus, runAction } = useStatusRunner();

  const refreshTasks = useCallback(async () => {
    const registered = await getRegisteredTasksAsync();
    setTasks(registered);
    setExecutions([...taskExecutionsLog.slice(-6)]);
    return registered.length;
  }, []);
  useEffect(() => {
    refreshTasks().catch((error: unknown) => {
      console.error("refreshTasks failed", error);
    });
  }, [refreshTasks]);

  return (
    <ScreenContainer>
      <SurfaceGroup>
        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Registered tasks
          </Text>
          <KeyValueRow
            label="registry"
            value={
              tasks
                .map((task) => `${task.taskName} (${task.taskType})`)
                .join("\n") || "none"
            }
          />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Executions
          </Text>
          <KeyValueRow
            label="log"
            value={executions.join("\n") || "none yet"}
          />
        </SurfaceCard>

        <SurfaceCard>
          <Text
            fontSize={17}
            fontWeight="bold"
            color={theme.text}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            Actions
          </Text>
          <Text fontSize={13} color={theme.textSecondary} iosRenderer="label">
            {actionStatus}
          </Text>
          <ButtonRow>
            <ActionButton
              label="Register demo task"
              onPress={runAction("registerTask", async () => {
                await registerTaskAsync(DEMO_TASK_NAME, "example", {
                  demo: true,
                });
                return refreshTasks();
              })}
            />
            <ActionButton
              label="Execute demo task"
              variant="tonal"
              onPress={runAction("executeTask", async () => {
                await executeTaskAsync(DEMO_TASK_NAME, { from: "example-app" });
                return refreshTasks();
              })}
            />
            <ActionButton
              label="Is available?"
              variant="tonal"
              onPress={runAction("isAvailable", () => isAvailableAsync())}
            />
            <ActionButton
              label="Is registered?"
              variant="tonal"
              onPress={runAction("isTaskRegistered", () =>
                isTaskRegisteredAsync(DEMO_TASK_NAME),
              )}
            />
            <ActionButton
              label="Unregister all"
              variant="tonal"
              onPress={runAction("unregisterAllTasks", async () => {
                await unregisterAllTasksAsync();
                return refreshTasks();
              })}
            />
          </ButtonRow>
        </SurfaceCard>
      </SurfaceGroup>
    </ScreenContainer>
  );
}

export function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Packages">
        <Stack.Screen
          name="Packages"
          component={PackagesScreen}
          options={{ title: "Nitro Packages" }}
        />
        <Stack.Screen
          name="Compat"
          component={CompatScreen}
          options={{ title: "nitro-compat" }}
        />
        <Stack.Screen
          name="WebBrowser"
          component={WebBrowserScreen}
          options={{ title: "nitro-web-browser" }}
        />
        <Stack.Screen
          name="NetworkInfo"
          component={NetworkInfoScreen}
          options={{ title: "nitro-network-info" }}
        />
        <Stack.Screen
          name="WebView"
          component={WebViewScreen}
          options={{ title: "@rohanskalkat/nitro-webview" }}
        />
        <Stack.Screen
          name="TaskManager"
          component={TaskManagerScreen}
          options={{ title: "nitro-task-manager" }}
        />
        <Stack.Screen
          name="StoreReview"
          component={StoreReviewScreen}
          options={{ title: "nitro-store-review" }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
