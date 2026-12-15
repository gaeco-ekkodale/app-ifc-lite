// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

// End-to-end test of IFClite in local-e2e (UC-11 M7, AB#9961). Needs the core, the IFC importer with file
// references (AB#9953) and the IFClite stack (docs/developer/05-development.md). Uses the real InstanceService rights, the real
// IFClite service, the platform object storage and the static viewer in a real Chrome.
//
//   cd tools/e2e && npm install && node e2e.mjs [--headed] [--chrome PATH] [--skip-expiry]
//
// Scenario (UC-11 8.2 / 10.2): two models of one building (two file references), a wall in each;
// presign + load both from the object storage in the viewer; the wall is selected in the model that
// contains it; no URL without read right; unsigned/expired URL rejected; foreign host cannot frame or
// drive the viewer; a browser without WebGPU gets a message.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)

const KEYCLOAK = process.env.GAECO_KEYCLOAK ?? 'http://localhost:9345'
const SERVICE = process.env.IFCLITE_SERVICE ?? 'http://localhost:5690'
const ALLOWED_PORT = 3199 // in IFCLITE_GAECO_ORIGINS of local-e2e/apps/IFClite.env
const FOREIGN_PORT = 3198 // not configured
const NO_ACCESS_USER = 'ifclite-e2e-no-access'
const NO_ACCESS_PASSWORD = 'ifclite-e2e-no-access'
const IFC_CLASS = 'https://identifier.buildingsmart.org/uri/buildingsmart/ifc/'
const FILE_REFERENCE = 'https://gaeco.ekkodale.com/ontology/mont#IfcFileResource'
const IS_ABOUT = 'https://gaeco.ekkodale.com/ontology/mont#isAbout'
const BUILDING_HAS_IFC_BUILDING = 'http://gaeco.example.org/links#BuildingHasIfcBuilding'

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const local = (iri) => (iri ?? '').split(/[#/]/).pop()

async function json(url, init = {}) {
  const response = await fetch(url, init)
  const text = await response.text()
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url}: HTTP ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : undefined
}

async function userToken(username, password) {
  const body = new URLSearchParams({ grant_type: 'password', client_id: 'core-plugin-host-client', username, password })
  return (await json(`${KEYCLOAK}/realms/gaeco/protocol/openid-connect/token`, { method: 'POST', body })).access_token
}

/** A gaeco user without any group, hence without read rights in any use case (idempotent). */
async function ensureNoAccessUser() {
  const body = new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: 'admin', password: 'admin' })
  const admin = (await json(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, { method: 'POST', body })).access_token
  const headers = { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' }
  const existing = await json(`${KEYCLOAK}/admin/realms/gaeco/users?exact=true&username=${NO_ACCESS_USER}`, { headers })
  if (existing.length === 0) {
    await fetch(`${KEYCLOAK}/admin/realms/gaeco/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        username: NO_ACCESS_USER, enabled: true, emailVerified: true, firstName: 'IFClite', lastName: 'E2E',
        email: `${NO_ACCESS_USER}@example.invalid`,
        credentials: [{ type: 'password', value: NO_ACCESS_PASSWORD, temporary: false }],
      }),
    })
  }
}

const presign = (token, fileNodeId) =>
  fetch(`${SERVICE}/api/presign`, {
    method: 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileNodeId }),
  })

/** Static server for host.html and the SDK modules on one port (one origin). */
function serve(port) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.map': 'application/json' }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`)
    const file = url.pathname === '/' ? path.join(HERE, 'host.html') : path.join(HERE, decodeURIComponent(url.pathname))
    if (!file.startsWith(HERE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}

function findChrome() {
  const candidates = [
    option('--chrome'),
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean)
  return candidates.find((c) => fs.existsSync(c))
}

/** The scenario data from the graph: a platform building with IfcBuildings in two projects, a file reference each, and a wall in each. */
async function scenario(config, token) {
  const headers = { Authorization: `Bearer ${token}` }
  const graph = await json(`${config.instanceServiceUrl}/${config.useCaseId}/Instances/graph`, { headers })
  const byId = new Map(graph.instances.map((i) => [i.id, i]))
  const parents = new Map()
  for (const r of graph.relations) {
    if (r.predicateUri === IS_ABOUT || r.predicateUri === BUILDING_HAS_IFC_BUILDING) continue
    parents.set(r.objectId, [...(parents.get(r.objectId) ?? []), r.subjectId])
  }
  const projectOf = (id, seen = new Set()) => {
    for (const p of parents.get(id) ?? []) {
      if (seen.has(p)) continue
      seen.add(p)
      if (local(byId.get(p)?.classificationId) === 'IfcProject') return p
      const found = projectOf(p, seen)
      if (found) return found
    }
    return undefined
  }
  const fileOf = new Map()
  for (const r of graph.relations)
    if (r.predicateUri === IS_ABOUT && byId.get(r.subjectId)?.classificationId === FILE_REFERENCE) fileOf.set(r.objectId, r.subjectId)

  const buildings = new Map()
  for (const r of graph.relations) {
    if (r.predicateUri !== BUILDING_HAS_IFC_BUILDING) continue
    const project = projectOf(r.objectId)
    if (fileOf.has(project)) buildings.set(r.subjectId, (buildings.get(r.subjectId) ?? new Set()).add(project))
  }
  const [buildingId, projectSet] = [...buildings.entries()].sort((a, b) => b[1].size - a[1].size)[0] ?? []
  const projects = [...(projectSet ?? [])]
  if (!buildingId || projects.length < 2) throw new Error('No platform building with two published IFC models - publish two IFC files first (docs/developer/05-development.md).')

  const walls = graph.instances.filter((i) => i.classificationId?.startsWith(IFC_CLASS) && local(i.classificationId) === 'IfcWall')
  const picked = []
  for (const project of projects.slice(0, 2)) {
    const wall = walls.find((w) => projectOf(w.id) === project)
    if (!wall) throw new Error(`No IfcWall in project ${project}`)
    const [meta] = await json(`${config.instanceServiceUrl}/${config.useCaseId}/Instances/metadata`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify([wall.id]),
    })
    const globalId = meta.properties.find((p) => local(p.id) === 'GlobalId' || p.name === 'GlobalId')?.value
    picked.push({ project, fileNodeId: fileOf.get(project), wallId: wall.id, globalId, fileName: byId.get(fileOf.get(project))?.name })
  }
  return { buildingId, models: picked }
}

async function main() {
  const config = await json(`${SERVICE}/api/config`)
  const admin = await userToken('admin', 'admin')
  const { buildingId, models } = await scenario(config, admin)
  console.log(`use case ${config.useCaseId}, building ${buildingId}`)
  for (const m of models) console.log(`  model ${m.fileName} (file ${m.fileNodeId}), wall ${m.wallId} GlobalId ${m.globalId}`)

  // ---- presign endpoint (T1, T4, BR-04/05) ----------------------------------------------------------
  const ok = await presign(admin, models[0].fileNodeId)
  const presigned = ok.ok ? await ok.json() : undefined
  check('reader gets a presigned URL for a file reference', ok.status === 200 && presigned?.url?.includes('X-Amz-Signature='), `HTTP ${ok.status}`)

  const viewerOrigin = new URL(config.viewerUrl).origin
  const download = await fetch(presigned.url, { headers: { Origin: viewerOrigin } })
  const head = (await download.text()).slice(0, 13)
  check('presigned URL loads the IFC from the object storage with CORS for the viewer', download.status === 200 && head === 'ISO-10303-21;' &&
    [viewerOrigin, '*'].includes(download.headers.get('access-control-allow-origin')), `HTTP ${download.status}, ACAO ${download.headers.get('access-control-allow-origin')}`)

  const unsigned = await fetch(presigned.url.split('?')[0])
  check('unsigned URL is rejected', unsigned.status === 403 || unsigned.status === 401 || unsigned.status === 404, `HTTP ${unsigned.status}`)
  const tampered = await fetch(presigned.url.replace(/X-Amz-Signature=([0-9a-f]{4})/, (_, s) => `X-Amz-Signature=${s === '0000' ? '1111' : '0000'}`))
  check('tampered signature is rejected', tampered.status === 403, `HTTP ${tampered.status}`)

  await ensureNoAccessUser()
  const outsider = await userToken(NO_ACCESS_USER, NO_ACCESS_PASSWORD)
  const denied = await presign(outsider, models[0].fileNodeId)
  const deniedBody = await denied.text()
  check('user without read right gets no URL', [403, 404].includes(denied.status) && !deniedBody.includes('X-Amz-Signature'), `HTTP ${denied.status}`)
  const anonymous = await presign(undefined, models[0].fileNodeId)
  check('request without token gets no URL', anonymous.status === 401, `HTTP ${anonymous.status}`)
  const wrongNode = await presign(admin, models[0].wallId)
  check('a node that is no file reference is not presigned', wrongNode.status === 422, `HTTP ${wrongNode.status}`)

  // ---- browser (T2, T3, T8, T10) -------------------------------------------------------------------
  const chrome = findChrome()
  if (!chrome) throw new Error('Chrome/Edge not found (--chrome PATH)')
  const servers = [await serve(ALLOWED_PORT), await serve(FOREIGN_PORT)]
  const headless = !flag('--headed')
  const browser = await chromium.launch({
    executablePath: chrome,
    headless,
    args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
    page.on('console', (m) => m.type() === 'error' && console.log(`  [browser] ${m.text().slice(0, 200)}`))
    await page.goto(`http://localhost:${ALLOWED_PORT}/`)
    await page.waitForFunction(() => window.e2eReady)
    const webgpu = await page.evaluate(() => window.e2e.hasWebGpu())
    console.log(`  WebGPU in this browser: ${webgpu}`)

    const created = await page.evaluate((u) => window.e2e.create(u).then(() => true, (e) => String(e)), config.viewerUrl)
    check('configured host frames the viewer and completes the handshake', created === true, String(created))

    if (created === true && webgpu) {
      const loaded = await page.evaluate(
        ([s, t, ids]) => window.e2e.addModels(s, t, ids).then((m) => m, (e) => String(e)),
        [SERVICE, admin, models.map((m) => m.fileNodeId)],
      )
      check('both models of the building load from the object storage', Array.isArray(loaded) && loaded.length === 2,
        Array.isArray(loaded) ? loaded.map((m) => `${m.modelId}: ${m.entities} entities in ${m.ms} ms`).join('; ') : loaded)

      const info = await page.evaluate(() => window.e2e.modelInfo())
      for (const [i, m] of models.entries()) {
        const resolved = await page.evaluate((g) => window.e2e.show(g), m.globalId)
        check(`wall ${i + 1} is selected and framed in the model that contains it`, resolved.length === 1, `resolved ${JSON.stringify(resolved)} of ${info.models.length} models`)
      }
      // AB#9965: the IFClite mouse controls reach the canvas (drag = orbit, wheel = zoom).
      await page.evaluate(() => {
        window.cams = []
        window.embed.on('camera-changed', (c) => window.cams.push(c))
      })
      const box = await page.locator('#viewer iframe').boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      for (let i = 1; i <= 20; i++) await page.mouse.move(box.x + box.width / 2 + i * 12, box.y + box.height / 2 + i * 4)
      await page.mouse.up()
      await page.mouse.wheel(0, -300)
      await page.waitForTimeout(800)
      const cams = await page.evaluate(() => window.cams)
      check('dragging and the wheel move the camera (orbit/zoom)', cams.length > 0,
        `${cams.length} camera events, last azimuth ${cams.length ? Math.round(cams[cams.length - 1].azimuth) : '-'}`)

      fs.mkdirSync(path.join(HERE, 'out'), { recursive: true })
      await page.waitForTimeout(1500)
      await page.screenshot({ path: path.join(HERE, 'out', 'wall-selected.png') })
      console.log(`  screenshot: ${path.join(HERE, 'out', 'wall-selected.png')}`)
    } else if (created === true) {
      check('both models of the building load from the object storage', false, 'no WebGPU adapter in this browser - run with --headed on a machine with a GPU')
    }

    // T3: a host that is not configured cannot frame the viewer (CSP frame-ancestors) -> no handshake.
    const foreign = await browser.newPage()
    await foreign.goto(`http://localhost:${FOREIGN_PORT}/`)
    await foreign.waitForFunction(() => window.e2eReady)
    const foreignResult = await foreign.evaluate((u) => window.e2e.create(u, 6000).then(() => 'connected', (e) => String(e)), config.viewerUrl)
    check('a host that is not configured cannot frame or drive the viewer', foreignResult !== 'connected', foreignResult)

    // T2: the guard forces the configured allowlist, whatever the framing page put into the URL.
    const direct = await browser.newPage()
    await direct.goto(`${config.viewerUrl}/v1?allowOrigin=${encodeURIComponent(`http://localhost:${FOREIGN_PORT}`)}&parentOrigin=http://evil.invalid`)
    const params = await direct.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)))
    check('viewer ignores an allowOrigin from the URL and uses the configured origins',
      !params.allowOrigin?.includes(`:${FOREIGN_PORT}`) && params.allowOrigin?.includes(`:${ALLOWED_PORT}`) && !params.parentOrigin,
      `allowOrigin=${params.allowOrigin}`)

    // T10: without WebGPU the viewer shows a message instead of an error.
    const context = await browser.newContext()
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }))
    const noGpu = await context.newPage()
    await noGpu.goto(`${config.viewerUrl}/v1`)
    await noGpu.waitForTimeout(3000)
    const text = await noGpu.evaluate(() => document.body.innerText)
    check('a browser without WebGPU gets a message', /webgpu/i.test(text), text.replace(/\s+/g, ' ').slice(0, 120))
  } finally {
    await browser.close()
    servers.forEach((s) => s.close())
  }

  // ---- expiry (T4) ---------------------------------------------------------------------------------
  if (!flag('--skip-expiry')) {
    const expires = Number(new URL(presigned.url).searchParams.get('X-Amz-Expires'))
    const issued = new URL(presigned.url).searchParams.get('X-Amz-Date')
    const issuedAt = Date.UTC(+issued.slice(0, 4), +issued.slice(4, 6) - 1, +issued.slice(6, 8), +issued.slice(9, 11), +issued.slice(11, 13), +issued.slice(13, 15))
    const wait = issuedAt + expires * 1000 + 3000 - Date.now()
    if (wait > 0) {
      console.log(`  waiting ${Math.round(wait / 1000)} s for the URL to expire (TTL ${expires} s, --skip-expiry to skip)`)
      await new Promise((r) => setTimeout(r, wait))
    }
    const expired = await fetch(presigned.url)
    check('presigned URL is rejected after its TTL', expired.status === 403, `HTTP ${expired.status}`)
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(2)
})
