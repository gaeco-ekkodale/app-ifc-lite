// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { useEffect, useState } from 'react'
import { useConfig } from '../api/ifclite'
import type { FileRef } from '../shared/plugin'
import { ErrorBox, LoadingPanel } from '../shared/ui'
import { errorText, type ViewerSession } from '../viewer/session'
import { useViewerSession } from '../viewer/useViewerSession'
import { Message, PREPARING, StatusBar, ViewerFrame } from './ViewerFrame'

/**
 * One IFC file another app hands over (FileRef, usually a blob: URL it fetched with its own token).
 * The file is read here, in the host page, and given to the viewer frame as a buffer: the frame runs
 * on another origin and cannot read a blob: URL of the host page.
 */
export function FileInModel({ file }: { file: FileRef }) {
  const config = useConfig()
  const { container, state, retry } = useViewerSession(config.data?.viewerUrl)
  const session = state.status === 'ready' ? state.session : undefined
  const [messages, setMessages] = useState<Message[]>([])
  /** While the file loads into an empty viewer: the centred loading state's detail line. */
  const [loading, setLoading] = useState<string | undefined>(undefined)

  // A new session or file starts with no messages and the loading state; without a session nothing
  // loads. Set while rendering, so the first frame already shows it.
  const [shown, setShown] = useState<{ session?: ViewerSession; url?: string; title?: string }>({})
  if (shown.session !== session || shown.url !== file.url || shown.title !== file.title) {
    setShown({ session, url: file.url, title: file.title })
    if (session) {
      setMessages([])
      setLoading(`${file.title ?? 'Modell'} wird geladen…`)
    } else {
      setLoading(undefined)
    }
  }

  useEffect(
    () => session?.onProblem((text) => setMessages((current) => [...current.filter((m) => m.text !== text), { text, tone: 'warning' }])),
    [session],
  )

  useEffect(() => {
    if (!session) return
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch(file.url)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const buffer = await response.arrayBuffer()
        if (cancelled) return
        await session.showBuffer(file.url, buffer)
      } catch (error) {
        if (!cancelled) setMessages([{ text: `Modell nicht geladen – ${errorText(error)}`, tone: 'error' }])
      } finally {
        if (!cancelled) setLoading(undefined)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [session, file.url, file.title])

  if (config.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-white">
        <LoadingPanel title={PREPARING} detail="Konfiguration wird geladen…" />
      </div>
    )
  }
  if (config.error) return <ErrorBox error={config.error} prefix="Konfiguration nicht geladen" />

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewerFrame
        container={container}
        state={state}
        retry={retry}
        loading={loading}
        overlay={<StatusBar messages={messages} onDismiss={(m) => setMessages((current) => current.filter((c) => c.text !== m.text))} />}
      />
    </div>
  )
}
