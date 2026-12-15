// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import type { Presigned } from '../api/ifclite'

/** The part of IFCLiteEmbed (@ifc-lite/embed-sdk) the session uses - small enough to fake in tests. */
export interface EmbedLike {
  addModel(url: string, name?: string): Promise<{ modelId: string }>
  /** LOAD_MODEL_BUFFER: a file the host page already holds (format viewer). */
  loadModelBuffer(buffer: ArrayBuffer): Promise<unknown>
  selectByGuid(guids: string[]): Promise<{ resolved: number[] }>
  fitToView(ids?: number[]): Promise<void>
  clearSelection(): Promise<void>
  isolate(ids: number[]): Promise<void>
  showAll(): Promise<void>
  setColors(colorMap: Record<number, [number, number, number, number]>): Promise<void>
  resetColors(): Promise<void>
  removeModel(modelId: string): Promise<void>
  setTypeVisibility(flags: { ifcGrid?: boolean; ifcAnnotations?: boolean } & { [K in HiddenTypeFlag]?: boolean }): Promise<void>
  getProperties(id: number): Promise<{ ifcType?: string }>
  setView(preset: 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right'): Promise<void>
  setCamera(azimuth: number, elevation: number): Promise<void>
  setSection(opts: { axis?: 'down' | 'front' | 'side'; position?: number; enabled?: boolean }): Promise<void>
  on(event: 'camera-changed', callback: (data: { azimuth: number; elevation: number }) => void): () => void
  on(event: 'entity-selected', callback: (data: { id: number; globalId?: string; modelId?: string; ifcType?: string }) => void): () => void
  on(event: 'entity-deselected', callback: () => void): () => void
  getModelInfo(): Promise<{ models: { modelId: string; name: string }[] }>
  on(event: 'model-loaded', callback: (data: { modelId?: string }) => void): () => void
  on(event: 'model-loading', callback: (data: { progress: number; phase: string }) => void): () => void
  destroy(): void
}

export interface ModelSource {
  /** The use case the file reference was found in; its rights decide. */
  useCaseId?: string
  fileNodeId: string
  name: string
}

export interface LoadReport {
  loaded: string[]
  failed: { source: ModelSource; message: string }[]
}

export type Presign = (source: ModelSource) => Promise<Presigned>

/** GlobalIds of a storey's elements, for the storey views. */
export type ContextLoader = () => Promise<string[]>

/** The storey shown: the same key for the storey and every element of it, so it is resolved once (AB#10133). */
export interface StoreyContext {
  key: string
  load: ContextLoader
}

export type ViewMode = 'building' | 'storey' | 'xray'

/** Message to the gaeco extension script of the viewer page (Viewer/gaeco-embed-ext.js). */
export type ExtensionMessage = { source: 'gaeco-ifclite-ext'; type: 'ZOOM_OUT'; steps: number }

/** Wheel steps out after framing an element: element in its context instead of filling the view. */
export const CONTEXT_ZOOM_STEPS = 3

/**
 * An element the user picked in the viewer: viewer id (for the view commands), IFC GlobalId, class and the file
 * reference of the model it is in (decides when a use case holds the same model twice).
 */
export interface Pick {
  id: number
  globalId: string
  ifcType?: string
  fileNodeId?: string
}

/**
 * How long after the session's own SELECT_BY_GUID an ENTITY_SELECTED counts as its echo: the event is emitted
 * after the viewer's next render, a few frames after the command's response. A user's click is not that fast.
 */
export const OWN_SELECTION_ECHO_MS = 400

/** Elevation of the oblique 3D view, degrees above the horizon. */
export const OBLIQUE_ELEVATION = 35
/** SET_CAMERA steps per turn: smooth enough to follow, short enough to stay snappy. */
export const TURN_STEPS = 8

const normalizeAzimuth = (degrees: number) => ((degrees % 360) + 360) % 360

/** SET_TYPE_VISIBILITY flags of the IFC classes IFClite hides by default. */
export type HiddenTypeFlag = 'spaces' | 'spatialZones' | 'openings' | 'virtualElements'

/** IFC classes IFClite hides by default (upstream TYPE_VISIBILITY_SEMANTIC_DEFAULTS), upper case, by their flag. */
const HIDDEN_BY_DEFAULT: Record<string, HiddenTypeFlag> = {
  IFCSPACE: 'spaces',
  IFCSPATIALZONE: 'spatialZones',
  IFCOPENINGELEMENT: 'openings',
  IFCOPENINGSTANDARDCASE: 'openings',
  IFCVIRTUALELEMENT: 'virtualElements',
}

/** Colour of the surroundings in "Durchsicht": light grey, mostly transparent. */
const GHOST: [number, number, number, number] = [0.8, 0.8, 0.8, 0.15]
/** Colour of the focused element in "Durchsicht": solid selection blue, so it stands out of the grey. */
const FOCUS: [number, number, number, number] = [0.15, 0.45, 0.95, 1]

/** Raised when the embed SDK's own 30 s request timeout fires while the viewer is still loading. */
const SDK_TIMEOUT = /timed out/i
/**
 * A load that failed while fetching the IFC (expired or refused presigned URL E3, network, CORS): worth one new
 * URL. The viewer reports these as "Failed to fetch model: <statusText>", where the status text is empty over
 * HTTP/2, so the status code alone is not enough to tell.
 */
const FETCH_FAILED = /fetch|\b40[13]\b|forbidden|expired|access ?denied/i

/** Load timing after the SDK gave up on ADD_MODEL (large models): see {@link ViewerSession} constructor. */
export interface LoadTiming {
  /** Hard upper bound for one model. */
  maxWaitMs: number
  /** Without progress from the viewer for this long, the load counts as failed (upstream aborts a fetch at 60 s). */
  stallMs: number
  /** How often the viewer's model list is read while waiting. */
  pollMs: number
}

export const DEFAULT_LOAD_TIMING: LoadTiming = { maxWaitMs: 10 * 60_000, stallMs: 75_000, pollMs: 2_000 }

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The message of an error for a user-facing hint. */
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** A load whose building was left while it ran (enterBuilding): its model is removed again, nothing is reported. */
class LoadCancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

/**
 * One IFClite viewer with the models of one or more file references (UC-11 B4-B6):
 * presign → ADD_MODEL per file reference (each only once), SELECT_BY_GUID across all models, FIT_TO_VIEW.
 */
export class ViewerSession {
  private readonly loaded = new Map<string, string>()
  private readonly loading = new Map<string, Promise<void>>()
  /** Incremented on every change of building; a load started under an older generation is discarded. */
  private generation = 0
  /** Model ids taken by a load, so two loads waiting for their late model never take the same one. */
  private readonly claimed = new Set<string>()

  constructor(
    private readonly embed: EmbedLike,
    private readonly presign: Presign,
    private readonly timing: LoadTiming = DEFAULT_LOAD_TIMING,
    private readonly extension?: (message: ExtensionMessage) => void,
  ) {
    // The orientation IFClite reports after orbits, preset views and SET_CAMERA; the turn buttons start from it.
    embed.on('camera-changed', (d) => {
      if (Number.isFinite(d.azimuth) && Number.isFinite(d.elevation)) this.pose = { azimuth: d.azimuth, elevation: d.elevation }
    })
  }

  // -- Blick (view direction, turning, section): embed commands only, upstream unchanged ------------------

  /** Last known orientation in degrees; until IFClite reports one, an oblique view from the south-west. */
  private pose = { azimuth: 45, elevation: 35 }
  private turning: Promise<void> = Promise.resolve()
  private section: number | null = null

  /** Plan view from above. */
  async lookFromAbove(): Promise<void> {
    await this.embed.setView('top')
  }

  /** Back to an oblique 3D view from the current side. */
  async lookOblique(): Promise<void> {
    await this.embed.setCamera(this.pose.azimuth, OBLIQUE_ELEVATION)
    this.pose = { ...this.pose, elevation: OBLIQUE_ELEVATION }
  }

  /**
   * Turns the view by `degrees` around the camera target - after "Zum Element" that is the element, so the
   * element stays in the middle, unlike a drag, which turns around the point under the mouse. Animated in small
   * SET_CAMERA steps; turns queue, so quick clicks add up.
   */
  turn(degrees: number): Promise<void> {
    this.turning = this.turning.then(async () => {
      const { azimuth, elevation } = this.pose
      for (let i = 1; i <= TURN_STEPS; i++) {
        await this.embed.setCamera(normalizeAzimuth(azimuth + (degrees * i) / TURN_STEPS), elevation)
      }
      this.pose = { azimuth: normalizeAzimuth(azimuth + degrees), elevation }
    }).catch((error) => this.report(`Drehen fehlgeschlagen: ${errorText(error)}`))
    return this.turning
  }

  /** Height of the horizontal section in percent of the model height (0 bottom, 100 top), null when off. */
  get sectionHeight(): number | null {
    return this.section
  }

  private sectionSending: Promise<void> | undefined

  /**
   * The wanted height is taken at once (the slider follows the pointer without snapping back); the viewer gets
   * one SET_SECTION at a time, always with the latest height, so a fast drag does not queue a command per pixel.
   */
  setSectionHeight(percent: number | null): Promise<void> {
    this.section = percent === null ? null : Math.max(0, Math.min(100, percent))
    this.notify()
    this.sectionSending ??= (async () => {
      try {
        let sent: number | null | undefined
        while (sent !== this.section) {
          sent = this.section
          if (sent === null) await this.embed.setSection({ enabled: false })
          else await this.embed.setSection({ axis: 'down', position: sent, enabled: true })
        }
      } finally {
        this.sectionSending = undefined
      }
    })()
    return this.sectionSending
  }

  /** Frames the focused element, then steps back a little so its surroundings are visible (AB#9965). */
  private async frameFocus(): Promise<void> {
    await this.embed.fitToView(this.focus)
    this.extension?.({ source: 'gaeco-ifclite-ext', type: 'ZOOM_OUT', steps: CONTEXT_ZOOM_STEPS })
  }

  isLoaded(fileNodeId: string): boolean {
    return this.loaded.has(fileNodeId)
  }

  private building: string | undefined

  /**
   * Models are kept while the user stays in one building (AB#9965): later elements only add what is missing.
   * Entering another building removes the models of the previous one first, so memory does not grow.
   */
  async enterBuilding(key: string): Promise<void> {
    if (this.building === key) return
    const previous = this.building
    this.building = key
    // Loads still running for the previous building finish under the old generation and remove their model.
    this.generation++
    this.loading.clear()
    if (previous !== undefined && this.loaded.size > 0) {
      await this.resetView()
      for (const modelId of this.loaded.values()) await this.removeModel(modelId)
      this.loaded.clear()
      this.contexts.clear()
      this.focusGuid = undefined
      this.home = undefined
      this.setFocus([])
      await this.revealTypeOf(undefined)
    }
  }

  /**
   * Loads every source not loaded yet (A5: loaded models are kept). A failing model is reported and skipped
   * (E2/E4/E5). Stops between sources once `cancelled()` is true or the building changed; sources not tried are
   * in neither list.
   */
  async ensureModels(sources: ModelSource[], cancelled: () => boolean = () => false): Promise<LoadReport> {
    const report: LoadReport = { loaded: [], failed: [] }
    const generation = this.generation
    // One at a time: parsing is heavy and the viewer frames the first model on its own.
    for (const source of sources) {
      if (cancelled() || generation !== this.generation) break
      try {
        await this.ensureModel(source)
        report.loaded.push(source.fileNodeId)
      } catch (error) {
        if (error instanceof LoadCancelled) break
        report.failed.push({ source, message: error instanceof Error ? error.message : String(error) })
      }
    }
    return report
  }

  private ensureModel(source: ModelSource): Promise<void> {
    if (this.loaded.has(source.fileNodeId)) return Promise.resolve()
    const pending = this.loading.get(source.fileNodeId)
    if (pending) return pending

    const loading = this.loading
    const run = this.load(source, this.generation).finally(() => {
      if (loading.get(source.fileNodeId) === run) loading.delete(source.fileNodeId)
    })
    loading.set(source.fileNodeId, run)
    return run
  }

  private async load(source: ModelSource, generation: number, retried = false): Promise<void> {
    const presigned = await this.presign(source)
    if (generation !== this.generation) throw new LoadCancelled()
    const name = presigned.fileName || source.name
    let modelId: string
    try {
      modelId = (await this.addModel(presigned.url, name)).modelId
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!retried && generation === this.generation && FETCH_FAILED.test(message)) {
        return this.load(source, generation, true) // E3: one new URL
      }
      throw new Error(`${name}: ${message}`, { cause: error })
    }
    if (generation !== this.generation) {
      // The user left the building while this model loaded (B2): it must not stay in the next one.
      await this.removeModel(modelId)
      throw new LoadCancelled()
    }
    this.loaded.set(source.fileNodeId, modelId)
  }

  private async removeModel(modelId: string): Promise<void> {
    this.claimed.delete(modelId)
    try {
      await this.embed.removeModel(modelId)
    } catch (error) {
      this.report(`Modell konnte nicht entfernt werden (${errorText(error)}).`)
    }
  }

  /**
   * ADD_MODEL. When the SDK gives up after 30 s on a large model, the viewer keeps loading but no response
   * arrives, and its MODEL_LOADED carries no model id. The model is then found by comparing the viewer's model
   * list (GET_MODEL_INFO, real ids) with the list from before the request. MODEL_LOADING progress counts as
   * activity; without any for `stallMs` the load counts as failed (the viewer reports no error for ADD_MODEL).
   */
  private async addModel(url: string, name: string): Promise<{ modelId: string }> {
    const before = new Set((await this.embed.getModelInfo()).models.map((m) => m.modelId))
    let lastActivity = Date.now()
    const offLoading = this.embed.on('model-loading', () => (lastActivity = Date.now()))
    const offLoaded = this.embed.on('model-loaded', () => (lastActivity = Date.now()))
    try {
      try {
        const added = await this.embed.addModel(url, name)
        this.claimed.add(added.modelId)
        return { modelId: added.modelId }
      } catch (error) {
        if (!(error instanceof Error) || !SDK_TIMEOUT.test(error.message)) throw error
      }
      const started = Date.now()
      for (;;) {
        await delay(this.timing.pollMs)
        const fresh = (await this.embed.getModelInfo()).models.filter(
          (m) => !before.has(m.modelId) && !this.claimed.has(m.modelId),
        )
        const found = fresh.find((m) => m.name === name) ?? (fresh.length === 1 ? fresh[0] : undefined)
        if (found) {
          this.claimed.add(found.modelId)
          return { modelId: found.modelId }
        }
        const now = Date.now()
        if (now - lastActivity > this.timing.stallMs) throw new Error('Der Viewer lädt das Modell nicht weiter')
        if (now - started > this.timing.maxWaitMs) throw new Error('Laden dauert zu lange')
      }
    } finally {
      offLoading()
      offLoaded()
    }
  }

  /**
   * Selects the element in whichever loaded model holds it and shows it. With a context (its storey from the
   * graph) the storey view is the default: elements rarely need the whole building (AB#9965). False: no
   * model contains it (E6).
   */
  async show(globalId: string, context?: StoreyContext): Promise<boolean> {
    const { resolved } = await this.select([globalId])
    await this.resetView()
    this.context = resolved.length > 0 ? context : undefined
    if (resolved.length === 0) {
      this.focusGuid = undefined
      this.home = undefined
      this.setFocus([])
      await this.deselect()
      await this.revealTypeOf(undefined)
      return false
    }
    await this.revealTypeOf(resolved[0])
    this.focusGuid = globalId
    this.home = { guid: globalId, ids: resolved, context }
    this.setFocus(resolved)
    if (context) await this.setMode('storey')
    else await this.frameFocus()
    return true
  }

  /**
   * Takes over an element the user picked as the focus of the view controls when this session did not see the
   * pick (the viewer was created anew while the host took it over); the camera and the view stay. The storey
   * becomes the context only in the building view, so a shown storey stays consistent. False: no loaded model
   * contains it.
   */
  async adopt(globalId: string, context?: StoreyContext): Promise<boolean> {
    const { resolved } = await this.select([globalId])
    if (resolved.length === 0) return false
    if (this.viewMode === 'building') this.context = context
    this.focusGuid = globalId
    this.setFocus(resolved)
    return true
  }

  /**
   * Shows only the storey, framed as a whole, without an element (an IfcBuildingStorey selected; the storey
   * itself has no geometry to select). False: none of its elements is in the loaded models; the building stays.
   */
  async showStorey(context: StoreyContext): Promise<boolean> {
    await this.resetView()
    this.context = context
    this.focusGuid = undefined
    this.home = undefined
    this.setFocus([])
    await this.deselect()
    await this.revealTypeOf(undefined)
    await this.setMode('storey')
    return this.viewMode === 'storey'
  }

  /**
   * Shows one IFC file the user already has (a format viewer gets it as a blob: URL of the host page, which the
   * viewer frame of another origin cannot fetch): the models of the previous building go, the file is handed
   * over as a buffer. Its model id is read from the viewer's model list, so leaving it removes it again.
   */
  async showBuffer(key: string, buffer: ArrayBuffer): Promise<void> {
    await this.enterBuilding(`file:${key}`)
    if (this.loaded.has(key)) return
    const generation = this.generation
    const before = new Set((await this.embed.getModelInfo()).models.map((m) => m.modelId))
    await this.embed.loadModelBuffer(buffer)
    const added = (await this.embed.getModelInfo()).models.find((m) => !before.has(m.modelId) && !this.claimed.has(m.modelId))
    if (!added) throw new Error('Der Viewer hat die Datei nicht als Modell übernommen')
    if (generation !== this.generation) {
      await this.removeModel(added.modelId)
      return
    }
    this.claimed.add(added.modelId)
    this.loaded.set(key, added.modelId)
    await this.embed.fitToView()
  }

  /** Frames all loaded models without an element focus (A4: project or building selected). */
  async overview(): Promise<void> {
    this.context = undefined
    this.focusGuid = undefined
    this.home = undefined
    this.setFocus([])
    await this.resetView()
    await this.deselect()
    await this.revealTypeOf(undefined)
    await this.embed.fitToView()
  }

  // ---- view controls (AB#9965): only existing embed commands, no camera code of our own ----

  private focus: number[] = []
  private focusGuid: string | undefined
  private viewMode: ViewMode = 'building'
  private context: StoreyContext | undefined
  /** Viewer ids of each storey's elements, per storey key; kept while the models stay loaded. */
  private readonly contexts = new Map<string, Promise<number[]>>()
  private readonly listeners = new Set<() => void>()

  /** The element the session shows (from show()); the view controls work on it. */
  get hasFocus(): boolean {
    return this.focus.length > 0
  }

  /** True when the storey is known (graph): the selected storey or the element's. */
  get hasContext(): boolean {
    return !!this.context
  }

  get mode(): ViewMode {
    return this.viewMode
  }

  private readonly problemListeners = new Set<(message: string) => void>()

  /**
   * Problems the user should see that do not fail the current call: a storey that could not be read (the storey
   * view then shows only the element), a model that could not be removed, a view command that failed.
   */
  onProblem(listener: (message: string) => void): () => void {
    this.problemListeners.add(listener)
    return () => {
      this.problemListeners.delete(listener)
    }
  }

  report(message: string): void {
    this.problemListeners.forEach((listener) => listener(message))
  }

  /** Called when focus or view mode change, so the view controls can follow. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** "Zum Element": back to the focused element after orbiting or zooming away. */
  async frameElement(): Promise<void> {
    if (this.hasFocus) await this.frameFocus()
  }

  /**
   * View modes:
   *  - building: every loaded model, normal colours, framed as a whole;
   *  - storey: only the storey in normal colours, the element selected (default for elements and storeys);
   *  - xray ("Durchsicht"): the storey transparent, the element solid blue - for elements covered by others.
   * Without a context, xray shows only the element and storey is not available; without an element, xray is not.
   */
  async setMode(mode: ViewMode): Promise<void> {
    if (mode === 'xray' && !this.hasFocus) return
    if (mode === 'storey' && !this.hasContext) return
    await this.resetView()
    if (mode === 'building') {
      this.viewMode = 'building'
      this.notify()
      await this.embed.fitToView()
      return
    }
    const context = await this.contextIds()
    if (!this.hasFocus) {
      // A storey without an element: nothing of it in the models means nothing to isolate.
      if (context.length > 0) {
        await this.embed.isolate(context)
        this.viewMode = 'storey'
      }
      this.notify()
      await this.embed.fitToView(context.length > 0 ? context : undefined)
      return
    }
    await this.embed.isolate([...context, ...this.focus])
    if (mode === 'xray' && context.length > 0) {
      const colors: Record<number, [number, number, number, number]> = {}
      for (const id of context) colors[id] = GHOST
      for (const id of this.focus) colors[id] = FOCUS
      await this.embed.setColors(colors)
    }
    this.viewMode = mode
    this.notify()
    await this.frameFocus()
  }

  private async contextIds(): Promise<number[]> {
    const context = this.context
    if (!context) return []
    let ids = this.contexts.get(context.key)
    if (!ids) {
      ids = this.resolveContext(context)
      this.contexts.set(context.key, ids)
      // A failed resolution is tried again on the next element instead of staying empty.
      ids.then((list) => list.length === 0 && this.contexts.delete(context.key)).catch(() => this.contexts.delete(context.key))
    }
    const focus = new Set(this.focus)
    return (await ids.catch(() => [] as number[])).filter((id) => !focus.has(id))
  }

  private async resolveContext(context: StoreyContext): Promise<number[]> {
    let guids: string[]
    try {
      guids = await context.load()
    } catch (error) {
      this.report(`Geschoss nicht geladen (${errorText(error)}) – es wird nur das Element gezeigt.`)
      return []
    }
    if (guids.length === 0) return []
    // SELECT_BY_GUID is the only GlobalId -> id resolution the embed offers; it also selects, so the
    // selection is restored afterwards.
    const { resolved } = await this.select(guids)
    if (this.focusGuid) await this.select([this.focusGuid])
    else await this.deselect()
    return resolved
  }

  /** The file reference of a loaded model, by the viewer's model id. */
  private fileOf(modelId: string | undefined): string | undefined {
    for (const [fileNodeId, loadedId] of this.loaded) if (loadedId === modelId) return fileNodeId
    return undefined
  }

  /**
   * Grid axes and annotations (dimensions, room tags): drawing content that hides the building in 3D
   * (a dense IfcGrid covers a whole model). Off by default in gaeco, a switch in the view bar.
   */
  private drawings = false

  get showsDrawings(): boolean {
    return this.drawings
  }

  async setDrawings(visible: boolean): Promise<void> {
    await this.embed.setTypeVisibility({ ifcGrid: visible, ifcAnnotations: visible })
    this.drawings = visible
    this.notify()
  }

  /** The hidden-by-default class this session made visible for the element shown. */
  private revealed: HiddenTypeFlag | undefined

  /**
   * IFClite hides spaces, openings, spatial zones and virtual elements by default: such an element is selected,
   * but not drawn, and framing it moves nothing. Its class is made visible while it is shown, and hidden again
   * once something else is shown. `id` undefined: nothing of such a class is shown.
   */
  private async revealTypeOf(id: number | undefined): Promise<void> {
    let flag: HiddenTypeFlag | undefined
    if (id !== undefined) {
      const ifcType = await this.embed.getProperties(id).then(
        (properties) => properties.ifcType,
        () => undefined,
      )
      flag = ifcType ? HIDDEN_BY_DEFAULT[ifcType.toUpperCase()] : undefined
    }
    if (flag === this.revealed) return
    try {
      if (this.revealed) await this.embed.setTypeVisibility({ [this.revealed]: false })
      if (flag) await this.embed.setTypeVisibility({ [flag]: true })
      this.revealed = flag
    } catch (error) {
      this.report(`Elementklasse nicht eingeblendet (${errorText(error)}).`)
    }
  }

  /**
   * The classes hidden by default hidden again: IFClite keeps type visibility in the storage of the viewer page,
   * so one revealed when the page closed would still show in the next viewer.
   */
  async hideRevealedTypes(): Promise<void> {
    await this.embed.setTypeVisibility({ spaces: false, spatialZones: false, openings: false, virtualElements: false })
    this.revealed = undefined
  }

  /** Back to normal colours and full visibility (building view). */
  private async resetView(): Promise<void> {
    if (this.viewMode === 'building') return
    if (this.viewMode === 'xray') await this.embed.resetColors()
    await this.embed.showAll()
    this.viewMode = 'building'
  }

  private setFocus(ids: number[]): void {
    this.focus = ids
    this.notify()
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener())
  }

  // ---- picks (AB#9967): what the user clicks in the viewer ----

  /**
   * IFClite reports every change of its selection as ENTITY_SELECTED, the session's own SELECT_BY_GUID included;
   * the protocol has no marker for the source. Events for the focused element and events shortly after the
   * session's own selection are therefore not treated as the user's picks.
   */
  private ownSelections = 0
  private ownSelectionUntil = 0

  private async ownSelection<T>(command: () => Promise<T>): Promise<T> {
    this.ownSelections++
    try {
      return await command()
    } finally {
      this.ownSelections--
      this.ownSelectionUntil = Date.now() + OWN_SELECTION_ECHO_MS
    }
  }

  private select(guids: string[]): Promise<{ resolved: number[] }> {
    return this.ownSelection(() => this.embed.selectByGuid(guids))
  }

  private deselect(): Promise<void> {
    return this.ownSelection(() => this.embed.clearSelection())
  }

  private get echoing(): boolean {
    return this.ownSelections > 0 || Date.now() < this.ownSelectionUntil
  }

  /**
   * Elements the user picks in the viewer, with the file reference of the model each is in, without the echoes
   * of the session's own selections.
   */
  onPick(callback: (pick: Pick) => void): () => void {
    return this.embed.on('entity-selected', (d) => {
      if (!d.globalId || this.echoing) return
      if (d.globalId === this.focusGuid) return
      callback({ id: d.id, globalId: d.globalId, ifcType: d.ifcType, fileNodeId: this.fileOf(d.modelId) })
    })
  }

  /** The user cleared the viewer's selection (a click into empty space), without the session's own echoes. */
  onDeselect(callback: () => void): () => void {
    return this.embed.on('entity-deselected', () => {
      if (!this.echoing) callback()
    })
  }

  /** The element the viewer was opened for (the last show()); a pick replaces the focus, not this. */
  private home: { guid: string; ids: number[]; context?: StoreyContext } | undefined

  /** True while a picked element, not the element the viewer was opened for, is the focus. */
  get focusIsPicked(): boolean {
    return this.hasFocus && this.focusGuid !== this.home?.guid
  }

  /**
   * The current focus becomes the element the viewer is open for: a pick the host took over (onSelectNode,
   * onLeafChange) and handed back as its new node. `context` is its storey from the graph; it becomes the
   * context only in the building view, so a storey on screen stays consistent with the view controls.
   */
  adoptFocusAsHome(context?: StoreyContext): void {
    if (!this.hasFocus || !this.focusGuid) return
    if (this.viewMode === 'building' && context) {
      this.context = context
      this.notify()
    }
    this.home = { guid: this.focusGuid, ids: [...this.focus], context: this.context }
  }

  /**
   * Back to the element the viewer was opened for as the focus of the view controls, without moving the camera
   * or selecting anything (the user just cleared the selection). In "Durchsicht" the colours follow.
   */
  async focusHome(): Promise<void> {
    const home = this.home
    if (!home) {
      this.focusGuid = undefined
      this.context = undefined
      this.setFocus([])
      return
    }
    this.focusGuid = home.guid
    this.context = home.context
    this.setFocus(home.ids)
    await this.recolorFocus()
  }

  /** GlobalId of the focused element (from show() or a pick), undefined without focus. */
  get focusGlobalId(): string | undefined {
    return this.hasFocus ? this.focusGuid : undefined
  }

  /**
   * A picked element becomes the focus of the view controls (Zum Element, Geschoss, Durchsicht, turns) without
   * moving the camera: it is already selected and on screen. In "Durchsicht" the colours follow the new focus.
   * In the building view `context` (the picked element's storey) is used the next time a storey view is chosen;
   * in a storey view the storey on screen stays the context.
   */
  async focusPicked(pick: Pick, context?: StoreyContext): Promise<void> {
    this.focusGuid = pick.globalId
    if (this.viewMode === 'building') this.context = context
    this.setFocus([pick.id])
    await this.recolorFocus()
  }

  /** In "Durchsicht": the surroundings grey, the current focus blue. */
  private async recolorFocus(): Promise<void> {
    if (this.viewMode !== 'xray') return
    const surroundings = await this.contextIds()
    await this.embed.resetColors()
    const colors: Record<number, [number, number, number, number]> = {}
    for (const id of surroundings) colors[id] = GHOST
    for (const id of this.focus) colors[id] = FOCUS
    await this.embed.setColors(colors)
  }

  destroy(): void {
    this.embed.destroy()
  }
}
