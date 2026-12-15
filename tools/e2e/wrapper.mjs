// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

// The real wrapper inside the real PluginHost (UC-11 B, T8): signs in through Keycloak, opens the IFClite
// menu route with ?nodeId=<wall> (the "Groß öffnen" view of the node viewer, same NodeInModel component as
// the InstanceService tab), and waits until the wrapper has loaded the models and selected the wall.
//
//   node wrapper.mjs <wallNodeId> [--host http://localhost:5000] [--headed]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const nodeId = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'))
const host = option('--host', 'http://localhost:5000')
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome']
  .find((c) => fs.existsSync(c))
if (!nodeId) throw new Error('usage: node wrapper.mjs <wallNodeId>')

const browser = await chromium.launch({
  executablePath: chrome,
  headless: !args.includes('--headed'),
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
})
let exitCode = 1
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const presigns = []
  page.on('response', (r) => r.url().includes('/api/presign') && presigns.push(r.status()))
  page.on('pageerror', (e) => console.log(`  [pageerror] ${String(e).slice(0, 300)}`))
  page.on('console', (m) => m.type() === 'error' && console.log(`  [console] ${m.text().slice(0, 300)}`))
  await page.goto(`${host}/ifclite?nodeId=${encodeURIComponent(nodeId)}`)

  // Keycloak login form of the shipped realm.
  const login = page.locator('#username')
  if (await login.waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false)) {
    await login.fill('admin')
    await page.fill('#password', 'admin')
    await page.click('#kc-login, [type=submit]')
  }
  // Back from Keycloak: wait for the shell, then navigate inside the app (a full reload would start
  // a new shell session). The PluginHost may have dropped the query on its sign-in redirect.
  await page.waitForURL((u) => u.origin === new URL(host).origin && !u.searchParams.has('code'), { timeout: 60000 })
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined)
  if (!page.url().includes('nodeId=')) {
    await page.evaluate((target) => {
      window.history.pushState({}, '', target)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }, `/ifclite?nodeId=${encodeURIComponent(nodeId)}`)
  }

  const frame = page.locator('[data-testid="ifclite-frame"] iframe')
  await frame.waitFor({ timeout: 60000 }).catch(async (error) => {
    fs.mkdirSync(path.join(HERE, 'out'), { recursive: true })
    await page.screenshot({ path: path.join(HERE, 'out', 'pluginhost-wrapper-failed.png') })
    console.log(`  url: ${page.url()}
  page: ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400)}`)
    throw error
  })
  // The wrapper clears its status line when every model is loaded and the element is shown.
  await page.waitForFunction(() => {
    const host = document.querySelector('[data-testid="ifclite-frame"]')
    const status = host?.parentElement?.innerText ?? ''
    return host?.querySelector('iframe') && !/geladen…|gestartet…/.test(status)
  }, null, { timeout: 120000 })
  await page.waitForTimeout(2000)
  const status = await page.locator('[data-testid="ifclite-frame"]').locator('..').innerText()
  fs.mkdirSync(path.join(HERE, 'out'), { recursive: true })
  const shot = path.join(HERE, 'out', 'pluginhost-wrapper.png')
  await page.screenshot({ path: shot })
  // AB#9965: an element opens in its storey; Durchsicht and Gebäude switch the view.
  const modes = page.getByRole('radiogroup', { name: 'Ansicht' })
  const checked = (name) => modes.getByRole('radio', { name }).getAttribute('aria-checked')
  const storeyDefault = await checked('Geschoss des Elements')
  await page.screenshot({ path: path.join(HERE, 'out', 'pluginhost-storey.png') })
  await modes.getByRole('radio', { name: /^Durchsicht/ }).click()
  await page.waitForTimeout(1500)
  const xray = await checked(/^Durchsicht/)
  await page.screenshot({ path: path.join(HERE, 'out', 'pluginhost-isolated.png') })
  await modes.getByRole('radio', { name: 'Gebäude' }).click()
  await page.waitForTimeout(1500)
  const building = await checked('Gebäude')
  await page.screenshot({ path: path.join(HERE, 'out', 'pluginhost-building.png') })
  const modesOk = storeyDefault === 'true' && xray === 'true' && building === 'true'
  console.log(`${modesOk ? 'PASS' : 'FAIL'}  view modes: storey by default ${storeyDefault}, Durchsicht ${xray}, Gebäude ${building}`)
  const bar = page.getByRole('toolbar', { name: 'Werkzeuge' })
  // Fullscreen in place: in and out (Esc) without navigation and without loading the models again.
  const presignsBefore = presigns.length
  const urlBefore = page.url()
  await bar.getByRole('button', { name: 'Vollbild' }).click()
  await page.waitForTimeout(800)
  const inFullscreen = await page.evaluate(() => !!document.fullscreenElement)
  // Fullscreen render scale: the viewer is laid out within the pixel budget and scaled up; dragging still orbits.
  const transform = await page.locator('[data-testid="ifclite-frame"]').evaluate((e) => e.style.transform)
  await page.screenshot({ path: path.join(HERE, 'out', 'pluginhost-fullscreen.png') })
  await page.mouse.move(960, 540)
  await page.mouse.down()
  for (let i = 1; i <= 15; i++) await page.mouse.move(960 + i * 15, 540 + i * 3)
  await page.mouse.up()
  await page.waitForTimeout(800)
  await page.screenshot({ path: path.join(HERE, 'out', 'pluginhost-fullscreen-orbit.png') })
  console.log(`${transform.startsWith('scale(') ? 'PASS' : 'FAIL'}  fullscreen render scale applied (${transform || 'none'})`)
  // A synthetic Escape does not leave real browser fullscreen (only the browser UI does), so the test
  // leaves through the same button; for users Esc works as everywhere.
  await bar.getByRole('button', { name: 'Vollbild beenden (Esc)' }).click()
  await page.waitForTimeout(800)
  const outOfFullscreen = await page.evaluate(() => !document.fullscreenElement)
  const kept = page.url() === urlBefore && presigns.length === presignsBefore
  console.log(`${inFullscreen && outOfFullscreen && kept ? 'PASS' : 'FAIL'}  fullscreen in place: in ${inFullscreen}, out again ${outOfFullscreen}, same page and no reload ${kept}`)
  // Viewer cache (AB#9965): leave to the menu page and come back - the parked viewer returns with its
  // models, nothing is presigned or loaded again.
  const presignsBeforeReturn = presigns.length
  const nodeUrl = new URL(page.url())
  await page.evaluate(() => {
    window.history.pushState({}, '', '/ifclite')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.getByText('veröffentlichte IFC-Modelle').waitFor({ timeout: 30000 })
  await page.evaluate((target) => {
    window.history.pushState({}, '', target)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, nodeUrl.pathname + nodeUrl.search)
  await page.waitForTimeout(4000)
  await page.locator('[data-testid="ifclite-frame"] iframe').waitFor({ timeout: 10000 })
  await page.screenshot({ path: path.join(HERE, 'out', 'pluginhost-return.png') })
  const reused = presigns.length === presignsBeforeReturn
  console.log(`${reused ? 'PASS' : 'FAIL'}  viewer kept across unmount: no new presign on return (${presigns.length - presignsBeforeReturn} new)`)
  const ok = presigns.length > 0 && presigns.every((s) => s === 200) && !/nicht|Fehler|kein/i.test(status)
  console.log(`${ok ? 'PASS' : 'FAIL'}  wrapper in the PluginHost loads the models and shows the node  (presign ${JSON.stringify(presigns)}, status "${status.trim().slice(0, 120)}")`)
  console.log(`  screenshot: ${shot}`)
  exitCode = ok ? 0 : 1
} finally {
  await browser.close()
}
process.exit(exitCode)
