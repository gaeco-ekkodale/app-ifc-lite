// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { viewerPool } from './pool'
import type { ViewerSession } from './session'

export type WebGpuSupport = 'checking' | 'supported' | 'unsupported'

/** WebGPU is mandatory for IFClite (no WebGL fallback in the embed). Checked before the iframe starts (E1). */
export async function detectWebGpu(nav: Navigator = navigator): Promise<boolean> {
  const gpu = (nav as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
  if (!gpu) return false
  try {
    return (await gpu.requestAdapter()) != null
  } catch {
    return false
  }
}

export type SessionState =
  | { status: 'checking' }
  | { status: 'unsupported' }
  | { status: 'starting' }
  | { status: 'ready'; session: ViewerSession }
  | { status: 'error'; error: Error }

/**
 * Mounts the IFClite embed viewer (static container, `${viewerUrl}/v1`) into the returned container
 * and hands out a {@link ViewerSession} after the READY/INIT handshake. The viewer is leased from the
 * page-wide pool, so it survives the host rebuilding the wrapper. The token never goes to the
 * viewer: models are loaded from presigned URLs.
 */
export function useViewerSession(viewerUrl: string | undefined, enabled = true) {
  const container = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<SessionState>({ status: 'checking' })
  const [attempt, setAttempt] = useState(0)
  const release = useRef<(() => void) | undefined>(undefined)

  // Released in a layout cleanup: it runs while the container is still in the document, so the pool can
  // park the iframe with moveBefore(). A passive cleanup runs after React removed the container.
  useLayoutEffect(
    () => () => {
      release.current?.()
      release.current = undefined
    },
    [viewerUrl, enabled, attempt],
  )

  useEffect(() => {
    if (!enabled || !viewerUrl || !container.current) return
    let cancelled = false
    const host = container.current

    setState({ status: 'checking' })
    void (async () => {
      if (!(await detectWebGpu())) {
        if (!cancelled) setState({ status: 'unsupported' })
        return
      }
      if (cancelled) return
      setState({ status: 'starting' })
      try {
        // A viewer kept from an earlier mount comes back with its models (pool.ts, AB#9965).
        const lease = await viewerPool.acquire(viewerUrl, host)
        if (cancelled) {
          lease.release()
          return
        }
        release.current = lease.release
        setState({ status: 'ready', session: lease.session })
      } catch (error) {
        if (cancelled) return
        host.replaceChildren()
        setState({ status: 'error', error: error instanceof Error ? error : new Error(String(error)) })
      }
    })()

    return () => {
      cancelled = true
      release.current?.()
      release.current = undefined
      host.replaceChildren()
    }
  }, [viewerUrl, enabled, attempt])

  // Disabled or without a viewer address the lease is released; never hand out the released session (S12).
  const current: SessionState = enabled && viewerUrl ? state : { status: 'checking' }
  return { container, state: current, retry: () => setAttempt((n) => n + 1) }
}
