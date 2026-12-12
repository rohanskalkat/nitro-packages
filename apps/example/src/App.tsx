import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  dismissAuthSession,
  dismissBrowser,
  getCustomTabsSupportingBrowsersAsync,
  coolDownAsync,
  mayInitWithUrlAsync,
  openAuthSessionAsync,
  openBrowserAsync,
  warmUpAsync,
} from 'nitro-web-browser'
import { Platform } from 'nitro-ui-core'
import { AppState, Linking } from 'nitro-compat'
import { createBottomTabNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { Image, ScrollView, ScrollViewContent, TapGestureRecognizer, Text, TextInput, useColorScheme, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import exploreIcon from './assets/icons/explore.svg'
import homeIcon from './assets/icons/home.svg'
import logo from './assets/logo.svg'

const Tab = createBottomTabNavigator()
function HomeScreen() {
  const colorScheme = useColorScheme()
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
      <Image image={logo} layout={{ width: 176, height: 80, marginBottom: 16 }} />
      <Text fontSize={28} color={colorScheme === 'dark' ? 'white' : 'black'}>NitroUI</Text>
      <Text color={0x666666ff} layout={{ marginTop: 8 }}>Edit src/App.tsx to get started.</Text>
    </View>
  )
}

type BrowserAction = () => Promise<void> | void

function ActionButton({ label, onPress }: { label: string; onPress: BrowserAction }) {
  const colorScheme = useColorScheme()
  const latestOnPress = useRef(onPress)
  latestOnPress.current = onPress
  const gestures = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => {
      void latestOnPress.current()
    }
    return [gesture]
  }, [])
  return (
    <View
      gestureRecognizers={gestures}
      style={{
        background: colorScheme === 'dark' ? 0x0a84ffff : 0x007affff,
        cornerRadius: 10,
      }}
      layout={{ paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' }}
    >
      <Text color={0xffffffff} fontSize={15} fontWeight="semibold">{label}</Text>
    </View>
  )
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function Section({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  const colorScheme = useColorScheme()
  return (
    <View layout={{ gap: 8 }}>
      <Text fontSize={18} fontWeight="semibold" color={colorScheme === 'dark' ? 'white' : 'black'}>{title}</Text>
      <Text fontSize={13} color={0x666666ff}>{description}</Text>
      {children}
    </View>
  )
}

function ButtonRow({ children }: { children: ReactNode }) {
  return <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const colorScheme = useColorScheme()
  return (
    <View layout={{ gap: 6 }}>
      <Text color={0x666666ff} fontSize={13}>{label}</Text>
      <TextInput
        defaultValue={value}
        onTextChanged={(change) => onChange(change.text)}
        style={{
          background: colorScheme === 'dark' ? 0x1c1c1eff : 0xffffffff,
          borderColor: 0x8e8e93ff,
          cornerRadius: 8,
        }}
        layout={{ borderWidth: 1, paddingHorizontal: 10 }}
      />
    </View>
  )
}

function ExploreScreen() {
  const colorScheme = useColorScheme()
  const insets = useSafeAreaInsets()
  const [browserUrl, setBrowserUrl] = useState('https://nitro-ui.com')
  const [authUrl, setAuthUrl] = useState('https://example.com')
  const [redirectUrl, setRedirectUrl] = useState('nitroexample://auth')
  const [status, setStatus] = useState('Ready')

  const run = useCallback((name: string, action: () => Promise<unknown>) => {
    return async () => {
      setStatus(`${name}: running`)
      try {
        const result = await action()
        setStatus(`${name}: ${JSON.stringify(result)}`)
      } catch (error) {
        setStatus(`${name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }, [])

  const openThenDismissBrowser = useCallback(async () => {
    const open = openBrowserAsync(browserUrl)
    await sleep(1500)
    const dismissal = await dismissBrowser()
    return { open: await open, dismissal }
  }, [browserUrl])

  const openThenDismissAuth = useCallback(async () => {
    const open = openAuthSessionAsync(authUrl, redirectUrl, { preferEphemeralSession: true })
    await sleep(1500)
    dismissAuthSession()
    return open
  }, [authUrl, redirectUrl])

  return (
    <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
      <ScrollViewContent>
        <View layout={{ paddingTop: insets.top + 20, paddingHorizontal: 20, paddingBottom: insets.bottom + 96, gap: 18 }}>
          <View layout={{ gap: 4 }}>
            <Text fontSize={24} fontWeight="bold" color={colorScheme === 'dark' ? 'white' : 'black'}>Web Browser</Text>
            <Text fontSize={13} color={0x666666ff}>Platform: {Platform.OS}</Text>
          </View>

          <View
            style={{ background: colorScheme === 'dark' ? 0x1c1c1eff : 0xf2f2f7ff, cornerRadius: 10 }}
            layout={{ padding: 12 }}
          >
            <Text color={colorScheme === 'dark' ? 'white' : 'black'} fontSize={13}>{status}</Text>
          </View>

          <Section
            title="Browser session"
            description="Open the URL and close the system browser yourself to test user cancellation. On iOS, the auto-dismiss flow verifies programmatic dismissal even though Safari covers this screen while it is open. Android cannot programmatically dismiss a Custom Tab."
          >
            <Field label="Browser URL" value={browserUrl} onChange={setBrowserUrl} />
            <ButtonRow>
              <ActionButton label="Open browser" onPress={run('openBrowser', () => openBrowserAsync(browserUrl))} />
              {Platform.OS === 'ios' && (
                <ActionButton label="Open + auto-dismiss" onPress={run('openThenDismissBrowser', openThenDismissBrowser)} />
              )}
            </ButtonRow>
          </Section>

          {Platform.OS === 'android' && (
            <Section
              title="Custom Tabs service"
              description="These controls do not open visible UI. Warm up binds to and prewarms the selected browser service, preload hints the likely URL, and cool down unbinds the service. List browsers reports installed browser packages capable of Custom Tabs; it is not a list of open browser windows."
            >
              <ButtonRow>
                <ActionButton label="Warm up service" onPress={run('warmUp', () => warmUpAsync())} />
                <ActionButton label="Preload URL" onPress={run('mayInitWithUrl', () => mayInitWithUrlAsync(browserUrl))} />
                <ActionButton label="Cool down" onPress={run('coolDown', () => coolDownAsync())} />
                <ActionButton label="List browser packages" onPress={run('browserPackages', () => getCustomTabsSupportingBrowsersAsync())} />
              </ButtonRow>
            </Section>
          )}

          <Section
            title="Authentication session"
            description="Open an auth URL and close it yourself to test cancellation, or use a redirecting auth URL to test completion. On iOS, the auto-dismiss flow uses an ephemeral session so the system consent prompt does not block automation. Programmatic auth dismissal is not available on Android."
          >
            <Field label="Auth URL" value={authUrl} onChange={setAuthUrl} />
            <Field label="Redirect URL" value={redirectUrl} onChange={setRedirectUrl} />
            <ButtonRow>
              <ActionButton label="Open auth session" onPress={run('openAuthSession', () => openAuthSessionAsync(authUrl, redirectUrl))} />
              {Platform.OS === 'ios' && (
                <ActionButton label="Open ephemeral + auto-dismiss" onPress={run('openThenDismissAuth', openThenDismissAuth)} />
              )}
            </ButtonRow>
          </Section>

          <Section
            title="Platform behavior"
            description={Platform.OS === 'android'
              ? 'On Android, openBrowserAsync resolves as opened after the Custom Tab launches. dismissBrowser is unsupported because Custom Tabs cannot be closed programmatically. maybeCompleteAuthSession is only implemented for web.'
              : 'On iOS, user-closing Safari resolves as cancel and programmatic dismissal resolves as dismiss. Custom Tabs service APIs are Android-only compatibility no-ops. maybeCompleteAuthSession is only implemented for web.'}
          />
        </View>
      </ScrollViewContent>
    </ScrollView>
  )
}

function CompatScreen() {
  const colorScheme = useColorScheme()
  const [appState, setAppState] = useState<string | null>(AppState.currentState)
  const [stateEvents, setStateEvents] = useState<string[]>([])
  const [initialUrl, setInitialUrl] = useState<string>('loading')
  const [links, setLinks] = useState<string[]>([])
  const [canOpen, setCanOpen] = useState<string>('loading')

  useEffect(() => {
    const stateSub = AppState.addEventListener('change', (state) => {
      setAppState(state)
      setStateEvents((prev) => [...prev.slice(-5), state])
    })
    const linkSub = Linking.addEventListener('url', ({ url }) => {
      setLinks((prev) => [...prev.slice(-5), url])
    })
    void Linking.getInitialURL().then((url) => setInitialUrl(url ?? 'null'))
    void Linking.canOpenURL('https://example.com').then((result) => setCanOpen(String(result)))
    return () => {
      stateSub.remove()
      linkSub.remove()
    }
  }, [])

  const color = colorScheme === 'dark' ? 'white' : 'black'
  return (
    <ScrollView layout={{ flex: 1 }}><ScrollViewContent layout={{ padding: 20, gap: 8 }}>
      <Text fontSize={20} fontWeight="bold" color={color}>nitro-compat validation</Text>
      <Text color={color}>{`currentState: ${appState ?? 'null'}`}</Text>
      <Text color={color}>{`state events: ${stateEvents.join(' -> ') || 'none'}`}</Text>
      <Text color={color}>{`initialURL: ${initialUrl}`}</Text>
      <Text color={color}>{`canOpenURL(https): ${canOpen}`}</Text>
      <Text color={color}>{`link events: ${links.join(' | ') || 'none'}`}</Text>
    </ScrollViewContent></ScrollView>
  )
}

export function App() {
  return (
    <NavigationContainer>
      <Tab.Navigator>
        <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'house' }, android: homeIcon }) }} />
        <Tab.Screen name="Browser" component={ExploreScreen} options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'safari' }, android: exploreIcon }) }} />
        <Tab.Screen name="Compat" component={CompatScreen} options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'link' }, android: exploreIcon }) }} />
      </Tab.Navigator>
    </NavigationContainer>
  )
}
