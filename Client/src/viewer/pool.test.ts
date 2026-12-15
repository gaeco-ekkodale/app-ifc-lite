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
import { ViewerPool } from './pool'
import type { EmbedLike } from './session'

/** Minimal DOM: elements with children and a moveBefore that only re-parents. */
class El {
  children: El[] = []
  parent: El | undefined
  dataset: Record<string, string> = {}
  style = { cssText: '' }
  isConnected = true
  constructor(public tag: string) {}
  get lastElementChild() {
    return this.children[this.children.length - 1] ?? null
  }
  appendChild(child: El) {
    child.parent?.children.splice(child.parent.children.indexOf(child), 1)
    child.parent = this
    this.children.push(child)
    return child
  }
  moveBefore(child: El) {
    this.appendChild(child)
  }
  setAttribute() {}
  replaceChildren() {
    this.children = []
  }
}

function setup() {
  const body = new El('body')
  const doc = { body, createElement: (tag: string) => new El(tag) } as unknown as Document
  const destroyed: number[] = []
  let created = 0
  const create = vi.fn(async (container: HTMLElement) => {
    const id = ++created
    ;(container as unknown as El).appendChild(new El(`iframe${id}`))
    return { destroy: () => destroyed.push(id), on: () => () => undefined } as unknown as EmbedLike
  })
  return { pool: new ViewerPool({ create, doc, idleMs: 1000 }), create, destroyed, body }
}

describe('ViewerPool', () => {
  it('parks the viewer on release and hands the same one back without a new iframe', async () => {
    const { pool, create, body } = setup()
    const first = new El('div')
    const lease = await pool.acquire('http://viewer', first as unknown as HTMLElement)
    const frame = first.children[0]
    lease.release()
    expect(first.children).toHaveLength(0)
    expect(body.children[0].children).toContain(frame) // parked, not destroyed

    const second = new El('div')
    const again = await pool.acquire('http://viewer', second as unknown as HTMLElement)
    expect(again.session).toBe(lease.session)
    expect(second.children).toEqual([frame])
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('disposes an idle viewer after the timeout and a viewer of another origin at once', async () => {
    vi.useFakeTimers()
    const { pool, destroyed } = setup()
    ;(await pool.acquire('http://a', new El('div') as unknown as HTMLElement)).release()
    vi.advanceTimersByTime(1001)
    expect(destroyed).toEqual([1])

    ;(await pool.acquire('http://a', new El('div') as unknown as HTMLElement)).release()
    await pool.acquire('http://b', new El('div') as unknown as HTMLElement)
    expect(destroyed).toEqual([1, 2])
    vi.useRealTimers()
  })

  it('does not pool a second viewer used at the same time', async () => {
    const { pool, create, destroyed } = setup()
    await pool.acquire('http://a', new El('div') as unknown as HTMLElement)
    const second = await pool.acquire('http://a', new El('div') as unknown as HTMLElement)
    second.release()
    expect(create).toHaveBeenCalledTimes(2)
    expect(destroyed).toEqual([2])
  })
})
