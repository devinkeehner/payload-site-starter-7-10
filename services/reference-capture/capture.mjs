import { chromium } from 'playwright-core'
import { fetchPublic, publicURL } from './network.mjs'

export async function screenshot(value, viewport, signal, load = fetchPublic) {
  let bytes = 0
  async function loadPage(target, requestSignal = signal) {
    for (let redirects = 0; ; redirects++) {
      const result = await load(target, requestSignal)
      bytes += result.body.length
      if (bytes > 18 * 1024 * 1024) throw new Error('Page assets exceed the byte limit')
      if (result.status < 300 || result.status >= 400 || !result.headers.location) return { target, result }
      if (redirects >= 5) throw new Error('Too many redirects')
      target = publicURL(new URL(result.headers.location, target).href)
    }
  }
  const main = await loadPage(publicURL(value))
  if (main.result.status < 200 || main.result.status >= 300 ||
      !/^text\/html\b/i.test(main.result.headers['content-type'] ?? '')) throw new Error('Unable to open an HTML page')
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    timeout: 12_000,
    env: { PATH: '/usr/bin:/bin', HOME: '/tmp', LANG: 'C.UTF-8' },
    args: ['--disable-background-networking', '--proxy-server=http://127.0.0.1:1',
      '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
  })
  const close = () => { void browser.close().catch(() => {}) }
  signal.addEventListener('abort', close, { once: true })
  let stage = 'browser setup'
  let mainResponseAvailable = true
  try {
    signal.throwIfAborted()
    const context = await browser.newContext({
      viewport: viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 900 },
      isMobile: viewport === 'mobile', hasTouch: viewport === 'mobile',
      serviceWorkers: 'block', acceptDownloads: false,
    })
    const page = await context.newPage()
    let requests = 0
    await context.routeWebSocket('**/*', socket => socket.close())
    await context.route('**/*', async route => {
      try {
        const request = route.request()
        if (request.method() !== 'GET' || request.resourceType() === 'media' ||
            ++requests > 96 || bytes > 18 * 1024 * 1024) {
          await route.abort()
          return
        }
        const target = publicURL(request.url())
        if (mainResponseAvailable && request.isNavigationRequest() && target.href === main.target.href) {
          mainResponseAvailable = false
          await route.fulfill(main.result)
          return
        }
        const assetSignal = AbortSignal.any([signal, AbortSignal.timeout(5_000)])
        const { result } = await loadPage(target, assetSignal)
        await route.fulfill(result)
      } catch {
        await route.abort().catch(() => {})
      }
    })
    stage = 'navigation'
    const response = await page.goto(main.target.href, { waitUntil: 'commit', timeout: 28_000 })
    if (!response?.ok()) throw new Error('Unable to open the public page')
    stage = 'page body'
    await page.waitForLoadState('load', { timeout: 8_000 }).catch(error => {
      if (error.name !== 'TimeoutError') throw error
    })
    await page.locator('body').waitFor({ state: 'visible', timeout: 4_000 })
    // Give client-rendered content a moment to settle after the page loads.
    await page.waitForTimeout(1_000)
    stage = 'screenshot'
    const image = await page.screenshot({ type: 'jpeg', quality: 72, animations: 'disabled', timeout: 8_000 })
    if (image.length <= 370_000) return image
    return await page.screenshot({ type: 'jpeg', quality: 50, animations: 'disabled', timeout: 5_000 })
  } catch (error) {
    error.captureStage = stage === 'navigation' && mainResponseAvailable
      ? 'navigation before browser requested HTML' : stage
    throw error
  } finally {
    signal.removeEventListener('abort', close)
    await browser.close().catch(() => {})
  }
}
