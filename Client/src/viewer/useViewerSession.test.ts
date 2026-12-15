// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { describe, expect, it } from 'vitest'
import { detectWebGpu } from './useViewerSession'

const nav = (gpu: unknown) => ({ gpu }) as unknown as Navigator

describe('detectWebGpu (E1)', () => {
  it('is false without navigator.gpu', async () => {
    expect(await detectWebGpu(nav(undefined))).toBe(false)
  })

  it('is false when no adapter is available or the request fails', async () => {
    expect(await detectWebGpu(nav({ requestAdapter: async () => null }))).toBe(false)
    expect(await detectWebGpu(nav({ requestAdapter: async () => Promise.reject(new Error('blocked')) }))).toBe(false)
  })

  it('is true with an adapter', async () => {
    expect(await detectWebGpu(nav({ requestAdapter: async () => ({}) }))).toBe(true)
  })
})

describe('renderScale (fullscreen pixel budget)', () => {
  it('keeps small areas at full resolution and scales large ones into the budget', async () => {
    const { renderScale, FULLSCREEN_PIXEL_BUDGET } = await import('./renderScale')
    expect(renderScale(800, 600)).toBe(1)
    const s = renderScale(2560, 1440)
    expect(s).toBeLessThan(1)
    expect(Math.round(2560 * s * 1440 * s)).toBeLessThanOrEqual(FULLSCREEN_PIXEL_BUDGET + 1)
    expect(renderScale(0, 0)).toBe(1)
  })
})
