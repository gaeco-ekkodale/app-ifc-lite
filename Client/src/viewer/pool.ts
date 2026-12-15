// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { IFCLiteEmbed } from '@ifc-lite/embed-sdk'
import { presign } from '../api/ifclite'
import { EmbedLike, errorText, ExtensionMessage, ViewerSession } from './session'

/**
 * Keeps one IFClite viewer alive across unmounts of the wrapper (AB#9965). The hosts rebuild a node viewer
 * when the side pane closes or another viewer tab is chosen; without this, every return would boot the
 * iframe again (WASM, WebGPU, download, parse). The idle viewer's iframe is parked in a hidden element with
 * `moveBefore()`, which keeps an iframe's document alive; plain re-insertion would reload it. Browsers
 * without `moveBefore()` fall back to a fresh viewer.
 */

type MovableParent = Element & { moveBefore?: (node: Node, child: Node | null) => void }

export interface Lease {
  session: ViewerSession
  release(): void
}

export interface PoolOptions {
  /** Creates the embed inside the container (default: IFCLiteEmbed.create). */
  create?: (container: HTMLElement, origin: string) => Promise<EmbedLike>
  /** How long an unused viewer is kept (default 10 minutes). */
  idleMs?: number
  /** The document to park in (tests). */
  doc?: Document
}

interface Entry {
  origin: string
  session: ViewerSession
  frame: HTMLElement
  inUse: boolean
  timer?: ReturnType<typeof setTimeout>
}

const defaultCreate = (container: HTMLElement, origin: string) =>
  IFCLiteEmbed.create({ container, origin, autoLoad: false, theme: 'light', timeout: 30_000 }) as Promise<EmbedLike>

export function canPark(doc: Document = document): boolean {
  return typeof (doc.body as MovableParent).moveBefore === 'function'
}

export class ViewerPool {
  private entry: Entry | undefined
  private parking: HTMLElement | undefined
  private readonly create: NonNullable<PoolOptions['create']>
  private readonly idleMs: number
  private readonly ownDoc: Document | undefined

  constructor(options: PoolOptions = {}) {
    this.create = options.create ?? defaultCreate
    this.idleMs = options.idleMs ?? 10 * 60_000
    this.ownDoc = options.doc
  }

  private get doc(): Document {
    return this.ownDoc ?? document
  }

  /** A viewer for `origin` inside `container`: the parked one if there is one, otherwise a new one. */
  async acquire(origin: string, container: HTMLElement): Promise<Lease> {
    const parked = this.entry
    if (parked && !parked.inUse && parked.origin === origin) {
      clearTimeout(parked.timer)
      try {
        ;(container as MovableParent).moveBefore!(parked.frame, null)
        parked.inUse = true
        return this.lease(parked)
      } catch {
        this.dispose(parked) // could not be moved without a reload: start fresh
      }
    }

    const embed = await this.create(container, origin)
    const frame = container.lastElementChild as HTMLElement | null
    // The extension script of the viewer page takes what the embed protocol lacks (context zoom).
    const target = new URL(origin).origin
    const extension = (message: ExtensionMessage) =>
      (frame as HTMLIFrameElement | null)?.contentWindow?.postMessage(message, target)
    // The SDK does not name its iframe; screen readers announce it by this title.
    if (frame?.tagName === 'IFRAME') frame.setAttribute('title', '3D-Viewer (IFClite)')
    const session = new ViewerSession(embed, (source) => presign(source.useCaseId ?? '', source.fileNodeId), undefined, extension)
    // Grid axes and annotations hide the building in 3D; a switch in the view bar shows them.
    await session.setDrawings(false).catch((error) => session.report(`Achsen nicht ausgeblendet (${errorText(error)}).`))
    await session.hideRevealedTypes().catch((error) => session.report(`Räume und Öffnungen nicht ausgeblendet (${errorText(error)}).`))
    // Only one viewer is kept; a second one at the same time (two hosts) is not pooled.
    if (!frame || !canPark(this.doc) || (this.entry && this.entry.inUse)) {
      return { session, release: () => session.destroy() }
    }
    if (this.entry) this.dispose(this.entry)
    const entry: Entry = { origin, session, frame, inUse: true }
    this.entry = entry
    return this.lease(entry)
  }

  private lease(entry: Entry): Lease {
    let released = false
    return {
      session: entry.session,
      release: () => {
        if (released) return
        released = true
        this.park(entry)
      },
    }
  }

  private park(entry: Entry): void {
    if (this.entry !== entry) {
      entry.session.destroy()
      return
    }
    try {
      if (!entry.frame.isConnected) throw new Error('detached')
      ;(this.parkingLot() as MovableParent).moveBefore!(entry.frame, null)
    } catch {
      // Already removed from the page (or not movable): it cannot be kept without a reload.
      this.dispose(entry)
      return
    }
    entry.inUse = false
    entry.timer = setTimeout(() => {
      if (this.entry === entry && !entry.inUse) this.dispose(entry)
    }, this.idleMs)
  }

  private dispose(entry: Entry): void {
    clearTimeout(entry.timer)
    entry.session.destroy()
    if (this.entry === entry) this.entry = undefined
  }

  /** Hidden but laid out (a canvas in display:none may lose its size), off screen, not focusable. */
  private parkingLot(): HTMLElement {
    if (this.parking?.isConnected) return this.parking
    const lot = this.doc.createElement('div')
    lot.setAttribute('aria-hidden', 'true')
    lot.setAttribute('inert', '')
    lot.dataset.ifcliteParking = ''
    lot.style.cssText = 'position:fixed;left:-20000px;top:0;width:800px;height:600px;overflow:hidden;visibility:hidden;pointer-events:none;'
    this.doc.body.appendChild(lot)
    this.parking = lot
    return lot
  }
}

/** One pool per page: every IFClite module instance (app, node viewer, file viewer) shares it. */
export const viewerPool = new ViewerPool()
