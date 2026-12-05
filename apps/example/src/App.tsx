import { useCallback, useMemo, useRef, useState } from 'react'
import {
  dismissAuthSession,
  dismissBrowser,
  getCustomTabsSupportingBrowsersAsync,
  coolDownAsync,
  maybeCompleteAuthSession,
  openAuthSessionAsync,
  openBrowserAsync,
  warmUpAsync,
} from 'nitro-web-browser'
import { Platform } from 'nitro-ui-core'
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

  return (
    <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
      <ScrollViewContent>
        <View layout={{ paddingTop: insets.top + 20, paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
          <Text fontSize={24} fontWeight="bold" color={colorScheme === 'dark' ? 'white' : 'black'}>Web Browser</Text>
          <Field label="Browser URL" value={browserUrl} onChange={setBrowserUrl} />
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <ActionButton label="Open browser" onPress={run('openBrowser', () => openBrowserAsync(browserUrl))} />
            <ActionButton label="Dismiss browser" onPress={run('dismissBrowser', () => dismissBrowser())} />
            <ActionButton label="Warm up" onPress={run('warmUp', () => warmUpAsync())} />
            <ActionButton label="Cool down" onPress={run('coolDown', () => coolDownAsync())} />
            <ActionButton label="List browsers" onPress={run('browsers', () => getCustomTabsSupportingBrowsersAsync())} />
          </View>
          <Field label="Auth URL" value={authUrl} onChange={setAuthUrl} />
          <Field label="Redirect URL" value={redirectUrl} onChange={setRedirectUrl} />
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <ActionButton label="Open auth session" onPress={run('openAuthSession', () => openAuthSessionAsync(authUrl, redirectUrl))} />
            <ActionButton label="Dismiss auth" onPress={run('dismissAuthSession', async () => dismissAuthSession())} />
            <ActionButton label="Complete auth" onPress={run('maybeCompleteAuthSession', async () => maybeCompleteAuthSession())} />
          </View>
          <View
            style={{ background: colorScheme === 'dark' ? 0x1c1c1eff : 0xf2f2f7ff, cornerRadius: 10 }}
            layout={{ padding: 12 }}
          >
            <Text color={colorScheme === 'dark' ? 'white' : 'black'} fontSize={13}>{status}</Text>
          </View>
        </View>
      </ScrollViewContent>
    </ScrollView>
  )
}

export function App() {
  return (
    <NavigationContainer>
      <Tab.Navigator>
        <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'house' }, android: homeIcon }) }} />
        <Tab.Screen name="Browser" component={ExploreScreen} options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'safari' }, android: exploreIcon }) }} />
      </Tab.Navigator>
    </NavigationContainer>
  )
}
