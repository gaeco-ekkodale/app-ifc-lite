// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { ReactNode, RefObject, useRef } from 'react'
import { useFullscreenRenderScale } from '../viewer/renderScale'
import { SessionState } from '../viewer/useViewerSession'
import { LoadingPanel, OUTLINED_BUTTON } from '../shared/ui'
import { ViewControls } from './ViewControls'

/** The viewer area: the iframe container plus the states around it (E1 no WebGPU, E7 no handshake). */
export function ViewerFrame({
  container,
  state,
  retry,
  overlay,
  topLeft,
  loading,
}: {
  container: RefObject<HTMLDivElement | null>
  state: SessionState
  retry: () => void
  /** Status messages, shown once the viewer is ready. */
  overlay?: ReactNode
  /** Floats at the top left over the viewer in every state (e.g. the way back of the menu page). */
  topLeft?: ReactNode
  /** While the first models load into an empty viewer: what is happening (centred, instead of an empty canvas). */
  loading?: string
}) {
  // The whole viewer area goes fullscreen in place (AB#9965): no navigation, models stay loaded,
  // Esc returns to exactly where the user was.
  const area = useRef<HTMLDivElement>(null)
  useFullscreenRenderScale(area, container)
  return (
    <div ref={area} className="relative min-h-[420px] w-full flex-1 bg-white">
      <div ref={container} className="absolute inset-0" data-testid="ifclite-frame" />
      {state.status === 'unsupported' && (
        <Cover>
          <p className="font-semibold">Browser nicht unterstützt</p>
          <p className="mt-1 text-gray-600">
            Der IFClite-Viewer benötigt WebGPU. Bitte einen aktuellen Chrome, Edge oder Safari (ab 26) mit aktivierter
            Hardwarebeschleunigung verwenden.
          </p>
        </Cover>
      )}
      {(state.status === 'checking' || state.status === 'starting') && (
        <Cover>
          <LoadingPanel title={PREPARING} detail="Viewer wird gestartet…" />
        </Cover>
      )}
      {state.status === 'ready' && loading && (
        <Cover>
          <LoadingPanel title={PREPARING} detail={loading} />
        </Cover>
      )}
      {state.status === 'error' && (
        <Cover role="alert">
          <p className="font-semibold text-red-800">Viewer konnte nicht gestartet werden</p>
          <p className="mt-1 text-gray-600">{state.error.message}</p>
          <button type="button" onClick={retry} className={`mt-3 ${OUTLINED_BUTTON}`}>
            Neu laden
          </button>
        </Cover>
      )}
      {/* Left column over the viewer; the view bar has the right side (ViewControls). */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 flex max-w-[calc(100%-6rem)] flex-col items-start gap-2">
        {topLeft}
        {state.status === 'ready' && overlay}
      </div>
      {state.status === 'ready' && !loading && <ViewControls session={state.session} area={area} />}
    </div>
  )
}

/** One title for every phase before the first model shows (lookup, start, load); only the detail changes. */
export const PREPARING = '3D-Viewer wird vorbereitet'

function Cover({ children, role }: { children: ReactNode; role?: 'alert' }) {
  return (
    <div role={role} className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-white/95 p-6 text-center text-sm">
      {children}
    </div>
  )
}

export type Message = { text: string; tone: 'info' | 'warning' | 'error' }

/**
 * Status line over the viewer (loading, hints, errors), announced by screen readers (polite; errors assertive).
 * With `onDismiss`, hints and errors can be closed.
 */
export function StatusBar({ messages, onDismiss }: { messages: Message[]; onDismiss?: (message: Message) => void }) {
  const tone = { info: 'bg-white/95 text-gray-800', warning: 'bg-amber-50 text-amber-900', error: 'bg-red-50 text-red-900' }
  return (
    <div className="flex flex-col items-start gap-1" role="status" aria-live="polite">
      {messages.map((m) => (
        <div
          key={m.text}
          role={m.tone === 'error' ? 'alert' : undefined}
          className={`pointer-events-auto flex items-start gap-2 rounded-md px-3 py-1.5 text-xs shadow-sm ${tone[m.tone]}`}
        >
          <span>{m.text}</span>
          {onDismiss && m.tone !== 'info' && (
            <button type="button" onClick={() => onDismiss(m)} aria-label="Hinweis schließen" className="-mr-1 font-bold opacity-60 hover:opacity-100">
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
