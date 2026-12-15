// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { RefObject, useEffect } from 'react'

/**
 * CSS-pixel budget of the viewer in fullscreen (AB#9965). IFClite renders one device pixel per CSS pixel while
 * the user navigates; a full screen has 4-8x the pixels of the side pane, which is where navigation stutters on
 * weaker GPUs. Above the budget the viewer is laid out smaller and scaled up with CSS - the browser maps pointer
 * events into a transformed iframe itself, so picking, orbit and zoom keep working.
 */
export const FULLSCREEN_PIXEL_BUDGET = 1_300_000

/** Scale (<= 1) that fits `width` x `height` into the budget. */
export function renderScale(width: number, height: number, budget = FULLSCREEN_PIXEL_BUDGET): number {
  if (!(width > 0 && height > 0)) return 1
  return Math.min(1, Math.sqrt(budget / (width * height)))
}

/** While `area` is the fullscreen element, lays `container` out at the budget and scales it up to fill. */
export function useFullscreenRenderScale(area: RefObject<HTMLElement | null>, container: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const apply = () => {
      const target = container.current
      if (!target) return
      const fullscreen = !!area.current && document.fullscreenElement === area.current
      const rect = area.current?.getBoundingClientRect()
      const scale = fullscreen && rect ? renderScale(rect.width, rect.height) : 1
      if (scale >= 1) {
        target.style.width = ''
        target.style.height = ''
        target.style.transform = ''
        target.style.transformOrigin = ''
        return
      }
      // Laid out small (the budget), displayed at full size.
      target.style.width = `${rect!.width * scale}px`
      target.style.height = `${rect!.height * scale}px`
      target.style.transform = `scale(${1 / scale})`
      target.style.transformOrigin = '0 0'
    }
    document.addEventListener('fullscreenchange', apply)
    window.addEventListener('resize', apply)
    return () => {
      document.removeEventListener('fullscreenchange', apply)
      window.removeEventListener('resize', apply)
    }
  }, [area, container])
}
