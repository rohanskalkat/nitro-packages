import { mock } from 'bun:test'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const isWebBrowserTest = Bun.main.split('\\').join('/').includes('/packages/nitro-web-browser/')

if (isWebBrowserTest) {
  const { registerHybridClassForTests, webBrowserEventHarness } = await import('./nitro-test-runtime')
  const packageRequire = createRequire(join(import.meta.dir, '../package.json'))
  const rendererManifest = packageRequire.resolve('nitro-ui-renderer/package.json')
  const colorModule = await import(`file://${join(dirname(rendererManifest), 'src/ColorValue.ts')}`)

  mock.module('nitro-ui-renderer', () => ({
    processColor: colorModule.processColor,
  }))

  class TestHybridObject {}

  registerHybridClassForTests('HybridObject', TestHybridObject)
  registerHybridClassForTests('NitroModulesProxy', TestHybridObject)
  registerHybridClassForTests('core.Platform', {
    OS: 'android',
  })
  registerHybridClassForTests('webbrowser.WebBrowser', webBrowserEventHarness.native)
}
