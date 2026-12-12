import { describe, expect, it } from 'bun:test'
import { compatEventHarness, resetCompatHarness } from './nitro-test-runtime'

function emitAppState(state: 'active' | 'background' | 'inactive' | 'unknown' | 'extension') {
  for (const listener of [...compatEventHarness.appStateListeners]) listener(state)
}

describe('AppState facade', () => {
  it('exposes the current native state through currentState', async () => {
    resetCompatHarness()
    compatEventHarness.currentAppState = 'background'
    const { AppState } = await import('../src/AppState')
    expect(AppState.currentState).toBe('background')
    compatEventHarness.currentAppState = undefined
    expect(AppState.currentState).toBeNull()
  })

  it('forwards native state changes to change listeners', async () => {
    resetCompatHarness()
    const { AppState } = await import('../src/AppState')
    const states: string[] = []
    const subscription = AppState.addEventListener('change', (state) => states.push(state))
    emitAppState('inactive')
    emitAppState('background')
    expect(states).toEqual(['inactive', 'background'])
    subscription.remove()
    emitAppState('active')
    expect(states).toEqual(['inactive', 'background'])
  })

  it('rejects unsupported event types', async () => {
    const { AppState } = await import('../src/AppState')
    expect(() => AppState.addEventListener('blur' as never, () => {})).toThrow(TypeError)
  })
})
