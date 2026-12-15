// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { describe, expect, it, vi } from 'vitest'
import type { Presigned } from '../api/ifclite'
import { EmbedLike, LoadTiming, ModelSource, OBLIQUE_ELEVATION, OWN_SELECTION_ECHO_MS, TURN_STEPS, ViewerSession } from './session'

type Listener = (data: never) => void

/** Embed fake: models hold GlobalIds; ADD_MODEL can be scripted to fail. */
class FakeEmbed implements EmbedLike {
  models: { url: string; name?: string; guids: string[]; modelId: string }[] = []
  listeners = new Map<string, Set<Listener>>()
  addResults: ((url: string, name?: string) => Promise<{ modelId: string }>)[] = []
  guidsByName: Record<string, string[]> = {}
  fitted: (number[] | undefined)[] = []
  destroyed = false

  /** What the viewer does for ADD_MODEL: the model gets a minted id and is in GET_MODEL_INFO from then on. */
  register(url: string, name?: string) {
    const modelId = `m${this.models.length + 1}`
    this.models.push({ url, name, guids: this.guidsByName[name ?? ''] ?? [], modelId })
    return { modelId }
  }

  addModel = vi.fn(async (url: string, name?: string) => {
    const scripted = this.addResults.shift()
    if (scripted) return scripted(url, name)
    return this.register(url, name)
  })

  buffers: ArrayBuffer[] = []
  /** LOAD_MODEL_BUFFER: like ADD_MODEL, the file becomes a model with a minted id. */
  async loadModelBuffer(buffer: ArrayBuffer) {
    this.buffers.push(buffer)
    this.register('buffer', 'buffer.ifc')
    return {}
  }

  selected: number[] = []

  async getModelInfo() {
    return {
      models: this.models.filter((m) => !this.removed.includes(m.modelId)).map((m) => ({ modelId: m.modelId, name: m.name ?? '' })),
    }
  }

  async selectByGuid(guids: string[]) {
    const resolved: number[] = []
    this.models.forEach((m, i) => guids.forEach((g) => m.guids.includes(g) && resolved.push((i + 1) * 1000)))
    this.selected = resolved
    return { resolved }
  }

  async fitToView(ids?: number[]) {
    this.fitted.push(ids)
  }

  // The viewer reports the cleared selection right after the command, like ENTITY_SELECTED.
  async clearSelection() {
    this.selected = []
    this.emit('entity-deselected', undefined)
  }

  isolated: number[] | null = null
  async isolate(ids: number[]) {
    this.isolated = ids
  }

  async showAll() {
    this.isolated = null
  }

  colors: Record<number, number[]> = {}
  async setColors(colorMap: Record<number, [number, number, number, number]>) {
    this.colors = { ...this.colors, ...colorMap }
  }

  async resetColors() {
    this.colors = {}
  }

  removed: string[] = []
  async removeModel(modelId: string) {
    this.removed.push(modelId)
  }

  typeVisibility: Record<string, boolean> = {}
  async setTypeVisibility(flags: Record<string, boolean>) {
    this.typeVisibility = { ...this.typeVisibility, ...flags }
  }

  /** IFC class per viewer id; unknown ids have none. */
  typeOf: Record<number, string> = {}
  async getProperties(id: number) {
    return { ifcType: this.typeOf[id] }
  }

  views: string[] = []
  async setView(preset: string) {
    this.views.push(preset)
  }

  cameras: [number, number][] = []
  async setCamera(azimuth: number, elevation: number) {
    this.cameras.push([azimuth, elevation])
  }

  sections: { axis?: string; position?: number; enabled?: boolean }[] = []
  async setSection(opts: { axis?: string; position?: number; enabled?: boolean }) {
    this.sections.push(opts)
  }

  on(event: string, callback: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(callback)
    return () => {
      this.listeners.get(event)!.delete(callback)
    }
  }

  emit(event: string, data: unknown) {
    this.listeners.get(event)?.forEach((fn) => fn(data as never))
  }

  destroy() {
    this.destroyed = true
  }
}

let urlCounter = 0
const presign = vi.fn(
  async ({ fileNodeId }: ModelSource): Promise<Presigned> => ({
    fileNodeId,
    url: `https://s3.example/ifc-files/${fileNodeId}.ifc?sig=${++urlCounter}`,
    expiresAt: '',
    fileName: `${fileNodeId}.ifc`,
  }),
)

describe('ViewerSession', () => {
  it('shows a file given as a buffer once, drops the previous building and can remove the file again', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    await session.enterBuilding('b1')
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])

    const buffer = new ArrayBuffer(8)
    await session.showBuffer('blob:x', buffer)
    await session.showBuffer('blob:x', buffer)
    await session.enterBuilding('b2')

    expect(embed.buffers).toEqual([buffer])
    // m1 = arch (left with b1), m2 = the buffer's real id (left with b2)
    expect(embed.removed).toEqual(['m1', 'm2'])
  })

  it('loads every model once and finds the element in the model that contains it (A1, A5)', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1'], 'hvac.ifc': ['duct-1'] }
    const session = new ViewerSession(embed, presign)
    const sources = [
      { fileNodeId: 'arch', name: 'Architektur' },
      { fileNodeId: 'hvac', name: 'TGA' },
    ]

    expect(await session.ensureModels(sources)).toEqual({ loaded: ['arch', 'hvac'], failed: [] })
    await session.ensureModels(sources)
    expect(embed.addModel).toHaveBeenCalledTimes(2)

    expect(await session.show('duct-1')).toBe(true)
    expect(embed.fitted[embed.fitted.length - 1]).toEqual([2000])
    expect(await session.show('unknown')).toBe(false)
  })

  it('asks for a new URL once when the storage refuses the first (E3)', async () => {
    const embed = new FakeEmbed()
    embed.addResults.push(() => Promise.reject(new Error('LOAD_FAILED: HTTP 403')))
    presign.mockClear()

    const report = await new ViewerSession(embed, presign).ensureModels([{ fileNodeId: 'arch', name: 'A' }])

    expect(report.loaded).toEqual(['arch'])
    expect(presign).toHaveBeenCalledTimes(2)
  })

  it('reports a model that cannot be loaded and continues with the next (E2, E5)', async () => {
    const embed = new FakeEmbed()
    const failingPresign = vi.fn(async (source: ModelSource) => {
      if (source.fileNodeId === 'denied') throw new Error('HTTP 404')
      return presign(source)
    })

    const report = await new ViewerSession(embed, failingPresign).ensureModels([
      { fileNodeId: 'denied', name: 'Gesperrt' },
      { fileNodeId: 'ok', name: 'Offen' },
    ])

    expect(report.loaded).toEqual(['ok'])
    expect(report.failed).toEqual([{ source: { fileNodeId: 'denied', name: 'Gesperrt' }, message: 'HTTP 404' }])
  })

  const quick: LoadTiming = { pollMs: 1, stallMs: 40, maxWaitMs: 2_000 }

  it('finds the real id of a large model the SDK gave up on, so it can be removed later (B1)', async () => {
    const embed = new FakeEmbed()
    embed.addResults.push((url, name) => {
      // The viewer goes on loading; MODEL_LOADED carries no id (upstream sends only stats).
      setTimeout(() => {
        embed.register(url, name)
        embed.emit('model-loaded', {})
      }, 5)
      return Promise.reject(new Error('ADD_MODEL timed out (30s)'))
    })
    const session = new ViewerSession(embed, presign, quick)

    expect(await session.ensureModels([{ fileNodeId: 'big', name: 'Big' }])).toEqual({ loaded: ['big'], failed: [] })
    await session.enterBuilding('a')
    await session.enterBuilding('b')

    expect(embed.removed).toEqual(['m1'])
  })

  it('reports a large model as failed when the viewer stops making progress', async () => {
    const embed = new FakeEmbed()
    embed.addResults.push(() => Promise.reject(new Error('ADD_MODEL timed out (30s)')))

    const report = await new ViewerSession(embed, presign, quick).ensureModels([{ fileNodeId: 'big', name: 'Big' }])

    expect(report.failed[0].message).toMatch(/lädt das Modell nicht weiter/)
  })

  it('removes a model that finishes after its building was left, and loads nothing more for it (B2)', async () => {
    const embed = new FakeEmbed()
    let finish: (() => void) | undefined
    embed.addResults.push((url, name) => new Promise((resolve) => (finish = () => resolve(embed.register(url, name)))))
    const session = new ViewerSession(embed, presign)
    await session.enterBuilding('x')

    const pending = session.ensureModels([
      { fileNodeId: 'x1', name: 'X1' },
      { fileNodeId: 'x2', name: 'X2' },
    ])
    await vi.waitFor(() => expect(finish).toBeDefined())
    await session.enterBuilding('y')
    finish!()

    expect(await pending).toEqual({ loaded: [], failed: [] })
    expect(embed.removed).toEqual(['m1'])
    expect(session.isLoaded('x1')).toBe(false)
    expect(embed.addModel).toHaveBeenCalledTimes(1)
  })

  it('stops between models when the caller cancels', async () => {
    const embed = new FakeEmbed()
    let cancelled = false
    embed.addResults.push(async (url, name) => {
      cancelled = true
      return embed.register(url, name)
    })

    const report = await new ViewerSession(embed, presign).ensureModels(
      [
        { fileNodeId: 'a', name: 'A' },
        { fileNodeId: 'b', name: 'B' },
      ],
      () => cancelled,
    )

    expect(report.loaded).toEqual(['a'])
    expect(embed.addModel).toHaveBeenCalledTimes(1)
  })

  it('retries once with a new URL when fetching the model failed without a status (HTTP/2, E3)', async () => {
    const embed = new FakeEmbed()
    embed.addResults.push(() => Promise.reject(new Error('Failed to fetch model: ')))
    presign.mockClear()

    const report = await new ViewerSession(embed, presign).ensureModels([{ fileNodeId: 'arch', name: 'A' }])

    expect(report.loaded).toEqual(['arch'])
    expect(presign).toHaveBeenCalledTimes(2)
  })

  it('reports a storey that cannot be read instead of silently showing only the element', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1'] }
    const session = new ViewerSession(embed, presign)
    const problems: string[] = []
    session.onProblem((p) => problems.push(p))
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])

    await session.show('wall-1', { key: 's', load: () => Promise.reject(new Error('HTTP 503')) })

    expect(problems).toEqual([expect.stringContaining('Geschoss nicht geladen (HTTP 503)')])
  })

  it('sends the latest section height only, one command at a time', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)

    const first = session.setSectionHeight(10)
    void session.setSectionHeight(20)
    void session.setSectionHeight(30)
    expect(session.sectionHeight).toBe(30)
    await first

    expect(embed.sections.map((s) => s.position)).toEqual([10, 30])
  })

  it('reports the GlobalId of a pick and ignores picks without one', () => {
    const embed = new FakeEmbed()
    const picks: string[] = []
    new ViewerSession(embed, presign).onPick((p) => picks.push(p.globalId))

    embed.emit('entity-selected', { id: 1, globalId: 'wall-1', ifcType: 'IfcWall' })
    embed.emit('entity-selected', { id: 2 })

    expect(picks).toEqual(['wall-1'])
  })

  it('reports the model a pick is in, so a model held twice resolves to the picked one', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1'], 'hvac.ifc': ['duct-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([
      { fileNodeId: 'arch', name: 'A' },
      { fileNodeId: 'hvac', name: 'T' },
    ])
    const picks: [string, string | undefined][] = []
    session.onPick((p) => picks.push([p.globalId, p.fileNodeId]))

    embed.emit('entity-selected', { id: 2000, globalId: 'duct-1', modelId: 'm2' })
    embed.emit('entity-selected', { id: 1000, globalId: 'wall-1', modelId: 'm1' })

    expect(picks).toEqual([
      ['duct-1', 'hvac'],
      ['wall-1', 'arch'],
    ])
  })

  it('does not take the echo of its own selection for a pick (AB#9967)', async () => {
    vi.useFakeTimers()
    try {
      const embed = new FakeEmbed()
      embed.guidsByName = { 'arch.ifc': ['wall-1', 'door-1'] }
      const session = new ViewerSession(embed, presign)
      await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])
      const picks: string[] = []
      session.onPick((p) => picks.push(p.globalId))

      await session.show('wall-1')
      embed.emit('entity-selected', { id: 1000, globalId: 'wall-1' }) // echo of SELECT_BY_GUID, also the focus
      embed.emit('entity-selected', { id: 1001, globalId: 'door-1' }) // within the echo window
      vi.advanceTimersByTime(OWN_SELECTION_ECHO_MS + 1)
      embed.emit('entity-selected', { id: 1001, globalId: 'door-1' }) // the user's click

      expect(picks).toEqual(['door-1'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to the element it was opened for when the user clears the selection (no camera move)', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'door-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])
    await session.show('wall-1')
    const framed = embed.fitted.length
    const cleared = vi.fn()
    session.onDeselect(cleared)
    await new Promise((r) => setTimeout(r, OWN_SELECTION_ECHO_MS + 20))

    await session.focusPicked({ id: 1001, globalId: 'door-1' })
    expect(session.focusIsPicked).toBe(true)
    embed.emit('entity-deselected', undefined)
    await session.focusHome()

    expect(cleared).toHaveBeenCalledTimes(1)
    expect(session.focusGlobalId).toBe('wall-1')
    expect(session.focusIsPicked).toBe(false)
    expect(embed.fitted).toHaveLength(framed)
  })

  it('does not report its own clearing of the selection as the user deselecting', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    const cleared = vi.fn()
    session.onDeselect(cleared)

    await session.overview() // its clearSelection is echoed as ENTITY_DESELECTED
    embed.emit('entity-deselected', undefined) // a late echo within the window

    expect(cleared).not.toHaveBeenCalled()
  })

  it('takes a pick the host confirmed as the new element it was opened for', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'door-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])
    await session.show('wall-1')

    await session.focusPicked({ id: 1001, globalId: 'door-1' })
    session.adoptFocusAsHome()
    await session.focusHome()

    expect(session.focusGlobalId).toBe('door-1')
    expect(session.focusIsPicked).toBe(false)
  })

  it('makes a picked element the focus without moving the camera; Durchsicht recolours it', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'door-1', 'slab-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])
    const storey = { key: 'storey', load: async () => ['wall-1', 'door-1', 'slab-1'] }
    await session.show('wall-1', storey)
    await session.setMode('xray')
    const framed = embed.fitted.length

    await session.focusPicked({ id: 1001, globalId: 'door-1' }, storey)

    expect(session.focusGlobalId).toBe('door-1')
    expect(embed.fitted).toHaveLength(framed)
    expect(embed.colors[1001]).toEqual([0.15, 0.45, 0.95, 1])
    expect(embed.colors[1000]).toEqual([0.8, 0.8, 0.8, 0.15])
  })

  it('an element opens in its storey; building, storey and Durchsicht switch cleanly (AB#9965)', async () => {
    const embed = new FakeEmbed()
    // The fake gives one id per model; the "slab" of the storey lives in the second model here.
    embed.guidsByName = { 'arch.ifc': ['wall-1'], 'hvac.ifc': ['duct-1', 'slab-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([
      { fileNodeId: 'arch', name: 'A' },
      { fileNodeId: 'hvac', name: 'H' },
    ])
    let changes = 0
    session.subscribe(() => changes++)

    // Without context (no storey known): building view, no storey, "Durchsicht" = element only.
    await session.show('duct-1')
    expect(session.mode).toBe('building')
    await session.setMode('storey')
    expect(session.mode).toBe('building')
    await session.setMode('xray')
    expect(embed.isolated).toEqual([2000])
    expect(embed.colors).toEqual({})

    // With the storey from the graph: storey view by default, normal colours, element framed.
    await session.show('wall-1', { key: 'storey-1', load: async () => ['wall-1', 'slab-1', 'unknown'] })
    expect(session.mode).toBe('storey')
    expect(embed.isolated).toEqual([2000, 1000])
    expect(embed.colors).toEqual({})
    expect(embed.fitted[embed.fitted.length - 1]).toEqual([1000])

    // Durchsicht: storey transparent, element solid blue; back to building restores everything.
    await session.setMode('xray')
    expect(Object.values(embed.colors)).toContainEqual([0.15, 0.45, 0.95, 1])
    await session.setMode('building')
    expect(embed.colors).toEqual({})
    expect(embed.isolated).toBeNull()
    expect(embed.fitted[embed.fitted.length - 1]).toBeUndefined()

    await session.frameElement()
    expect(embed.fitted[embed.fitted.length - 1]).toEqual([1000])

    // An overview (building/project selected) drops focus and storey.
    await session.overview()
    expect(session.hasFocus).toBe(false)
    expect(session.hasContext).toBe(false)
    expect(changes).toBeGreaterThan(0)
  })

  it('resolves the storey of an element once for all its elements (AB#10133)', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'door-1'], 'hvac.ifc': ['slab-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([
      { fileNodeId: 'arch', name: 'A' },
      { fileNodeId: 'hvac', name: 'H' },
    ])
    const load = vi.fn(async () => ['wall-1', 'door-1', 'slab-1'])

    await session.show('wall-1', { key: 'storey-1', load })
    await session.show('door-1', { key: 'storey-1', load })
    expect(load).toHaveBeenCalledTimes(1)
    expect(session.mode).toBe('storey')
    expect(embed.isolated).toEqual(expect.arrayContaining([1000, 2000]))
  })

  it('a storey shows only itself; element, other storey and building follow in place (AB#9965)', async () => {
    const embed = new FakeEmbed()
    // One id per model: storey 1 lives in arch (1000), storey 2 in hvac (2000).
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'door-1'], 'hvac.ifc': ['duct-2'] }
    const session = new ViewerSession(embed, presign)
    await session.enterBuilding('b1')
    await session.ensureModels([
      { fileNodeId: 'arch', name: 'A' },
      { fileNodeId: 'hvac', name: 'H' },
    ])
    const storey1 = vi.fn(async () => ['wall-1', 'door-1'])
    const storey2 = vi.fn(async () => ['duct-2'])

    // The storey: isolated and framed, nothing selected, only "Gebäude" and "Geschoss" make sense.
    expect(await session.showStorey({ key: 's1', load: storey1 })).toBe(true)
    expect(session.mode).toBe('storey')
    expect(embed.isolated).toEqual([1000, 1000])
    expect(embed.fitted[embed.fitted.length - 1]).toEqual([1000, 1000])
    expect(embed.selected).toEqual([])
    expect(session.hasFocus).toBe(false)
    expect(session.hasContext).toBe(true)
    await session.setMode('xray')
    expect(session.mode).toBe('storey')

    // Building and back to the storey.
    await session.setMode('building')
    expect(embed.isolated).toBeNull()
    await session.setMode('storey')
    expect(embed.isolated).toEqual([1000, 1000])

    // An element of it: same storey key, resolved once; then another storey and the building.
    expect(await session.show('door-1', { key: 's1', load: storey1 })).toBe(true)
    expect(session.mode).toBe('storey')
    expect(embed.selected).toEqual([1000])
    expect(storey1).toHaveBeenCalledTimes(1)
    expect(await session.showStorey({ key: 's2', load: storey2 })).toBe(true)
    expect(embed.isolated).toEqual([2000])
    expect(embed.selected).toEqual([])
    await session.overview()
    expect(session.mode).toBe('building')
    expect(session.hasContext).toBe(false)
    expect(embed.addModel).toHaveBeenCalledTimes(2)
    expect(embed.removed).toEqual([])

    // A storey without elements in the models: the building stays.
    expect(await session.showStorey({ key: 's3', load: async () => ['elsewhere'] })).toBe(false)
    expect(session.mode).toBe('building')
    expect(embed.isolated).toBeNull()
  })

  it('takes over a picked element as focus without moving the camera or the view', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'slab-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])
    const storey = { key: 'storey-1', load: async () => ['wall-1', 'slab-1'] }
    await session.showStorey(storey)
    const fitted = embed.fitted.length

    // In a storey view the storey on screen stays the context, also once the host confirmed the pick.
    const otherStorey = vi.fn(async () => [] as string[])
    await session.focusPicked({ id: 1000, globalId: 'wall-1' }, { key: 'storey-2', load: otherStorey })
    session.adoptFocusAsHome({ key: 'storey-2', load: otherStorey })
    expect(session.hasFocus).toBe(true)
    expect(session.mode).toBe('storey')
    expect(embed.fitted.length).toBe(fitted)
    await session.setMode('storey')
    expect(session.mode).toBe('storey')
    expect(otherStorey).not.toHaveBeenCalled()
    await session.frameElement()
    expect(embed.fitted[embed.fitted.length - 1]).toEqual([1000])
  })

  it('in the building view a confirmed pick gets its storey for the storey views', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'slab-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])

    await session.focusPicked({ id: 1000, globalId: 'wall-1' })
    expect(session.hasContext).toBe(false)
    session.adoptFocusAsHome({ key: 'storey-1', load: async () => ['wall-1', 'slab-1'] })

    expect(session.hasContext).toBe(true)
    await session.setMode('storey')
    expect(session.mode).toBe('storey')
  })

  it('a new session takes over a pick it did not see as focus, without moving the camera', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1', 'slab-1'] }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])
    const fitted = embed.fitted.length
    const picks: string[] = []
    session.onPick((p) => picks.push(p.globalId))

    expect(await session.adopt('wall-1', { key: 'storey-1', load: async () => ['wall-1', 'slab-1'] })).toBe(true)
    embed.emit('entity-selected', { id: 1000, globalId: 'wall-1' }) // echo of its own selection

    expect(session.focusGlobalId).toBe('wall-1')
    expect(session.hasContext).toBe(true)
    expect(session.mode).toBe('building')
    expect(embed.fitted.length).toBe(fitted)
    expect(picks).toEqual([])
    expect(await session.adopt('elsewhere')).toBe(false)
    expect(session.focusGlobalId).toBe('wall-1')
  })

  it('hides grid axes and annotations on request', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    await session.setDrawings(false)
    expect(embed.typeVisibility).toEqual({ ifcGrid: false, ifcAnnotations: false })
    expect(session.showsDrawings).toBe(false)
    await session.setDrawings(true)
    expect(session.showsDrawings).toBe(true)
  })

  it('shows an opening or a space although IFClite hides its class, and hides the class again afterwards', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['opening-1'], 'hvac.ifc': ['duct-1'] }
    embed.typeOf = { 1000: 'IFCOPENINGELEMENT', 2000: 'IfcDuctSegment' }
    const session = new ViewerSession(embed, presign)
    await session.ensureModels([
      { fileNodeId: 'arch', name: 'A' },
      { fileNodeId: 'hvac', name: 'H' },
    ])

    await session.show('opening-1')
    expect(embed.typeVisibility).toEqual({ openings: true })
    expect(embed.fitted[embed.fitted.length - 1]).toEqual([1000])

    await session.show('duct-1')
    expect(embed.typeVisibility).toEqual({ openings: false })

    await session.show('opening-1')
    await session.overview()
    expect(embed.typeVisibility).toEqual({ openings: false })
  })

  it('hides the classes a closed viewer may have left visible', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    await session.hideRevealedTypes()
    expect(embed.typeVisibility).toEqual({ spaces: false, spatialZones: false, openings: false, virtualElements: false })
  })

  it('keeps models within a building and drops them when another building is entered (AB#9965)', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    await session.enterBuilding('b1')
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])
    await session.enterBuilding('b1')
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }, { fileNodeId: 'hvac', name: 'H' }])
    expect(embed.addModel).toHaveBeenCalledTimes(2)
    expect(embed.removed).toEqual([])

    await session.enterBuilding('b2')
    expect(embed.removed).toEqual(['m1', 'm2'])
    expect(session.isLoaded('arch')).toBe(false)
  })

  it('steps back from a framed element through the viewer extension (AB#9965)', async () => {
    const embed = new FakeEmbed()
    embed.guidsByName = { 'arch.ifc': ['wall-1'] }
    const messages: unknown[] = []
    const session = new ViewerSession(embed, presign, undefined, (m) => messages.push(m))
    await session.ensureModels([{ fileNodeId: 'arch', name: 'A' }])

    await session.show('wall-1')
    await session.frameElement()
    expect(messages).toEqual([
      { source: 'gaeco-ifclite-ext', type: 'ZOOM_OUT', steps: 3 },
      { source: 'gaeco-ifclite-ext', type: 'ZOOM_OUT', steps: 3 },
    ])
  })
})

describe('ViewerSession – Blick (view direction, turning, section)', () => {
  it('turns around the camera target from the orientation IFClite reported, in small steps', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    embed.emit('camera-changed', { azimuth: 350, elevation: 20 })

    await session.turn(40)

    expect(embed.cameras).toHaveLength(TURN_STEPS)
    expect(embed.cameras[0]).toEqual([355, 20])
    expect(embed.cameras[TURN_STEPS - 1]).toEqual([30, 20])
  })

  it('adds up quick turns instead of starting each from the same pose', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    embed.emit('camera-changed', { azimuth: 0, elevation: 30 })

    await Promise.all([session.turn(-45), session.turn(-45)])

    expect(embed.cameras[embed.cameras.length - 1]).toEqual([270, 30])
  })

  it('switches between plan view and the oblique view from the current side', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    embed.emit('camera-changed', { azimuth: 120, elevation: 89 })

    await session.lookFromAbove()
    await session.lookOblique()

    expect(embed.views).toEqual(['top'])
    expect(embed.cameras).toEqual([[120, OBLIQUE_ELEVATION]])
  })

  it('cuts horizontally at a height in percent and switches the cut off', async () => {
    const embed = new FakeEmbed()
    const session = new ViewerSession(embed, presign)
    const changes = vi.fn()
    session.subscribe(changes)

    await session.setSectionHeight(140)
    expect(embed.sections[embed.sections.length - 1]).toEqual({ axis: 'down', position: 100, enabled: true })
    await session.setSectionHeight(null)

    expect(embed.sections[embed.sections.length - 1]).toEqual({ enabled: false })
    expect(session.sectionHeight).toBeNull()
    expect(changes).toHaveBeenCalledTimes(2)
  })
})
