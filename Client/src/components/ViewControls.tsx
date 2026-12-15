// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { ReactNode, RefObject, useEffect, useReducer, useState } from 'react'
import { errorText, type ViewerSession, type ViewMode } from '../viewer/session'

/** One click on ↺/↻: an eighth of a turn. */
const TURN_DEGREES = 45
/** Where a new section starts: about the upper half of a ground floor in a two- or three-storey model. */
const DEFAULT_SECTION_HEIGHT = 40

/**
 * Minimal view bar (AB#9965), top right (bottom right belongs to the hosts' floating buttons):
 *  - view mode: Gebäude | Geschoss | Durchsicht - for an element or a storey the storey is the default;
 *  - Blick: Draufsicht (SET_VIEW top), 3D-Ansicht and ↺/↻ (SET_CAMERA around the camera target), Schnitt
 *    (SET_SECTION, horizontal, height slider);
 *  - Zum Element, Vollbild (Fullscreen API on the viewer area: no navigation, Esc returns), Bedienung.
 * Camera movement is IFClite's own (drag = orbit, middle/Shift+drag = pan, wheel = zoom); the bar only sends
 * existing embed commands through the session.
 */
export function ViewControls({ session, area }: { session: ViewerSession; area: RefObject<HTMLDivElement | null> }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [help, setHelp] = useState(false)
  useEffect(() => session.subscribe(rerender), [session])
  useEffect(() => {
    document.addEventListener('fullscreenchange', rerender)
    return () => document.removeEventListener('fullscreenchange', rerender)
  }, [])

  // A failed command is shown over the viewer (session problems), not swallowed.
  const fail = (what: string) => (error: unknown) => session.report(`${what} fehlgeschlagen: ${errorText(error)}`)
  const fullscreen = !!area.current && document.fullscreenElement === area.current
  const toggleFullscreen = () => {
    if (fullscreen) void document.exitFullscreen().catch(fail('Vollbild beenden'))
    else void area.current?.requestFullscreen().catch(fail('Vollbild'))
  }
  const mode = (m: ViewMode) => () => void session.setMode(m).catch(fail('Ansicht wechseln'))
  const run = (what: string, action: () => Promise<void>) => () => void action().catch(fail(what))
  const section = session.sectionHeight
  const turnTarget = session.hasFocus ? ' (um das Element)' : ''

  return (
    // Top right: the bottom right corner belongs to the host pages (e.g. their floating help button).
    <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-2">
      <div className="flex flex-col overflow-hidden rounded-md bg-white/95 shadow-md" role="radiogroup" aria-label="Ansicht">
        <Tool label="Gebäude" pressed={session.mode === 'building'} role="radio" onClick={mode('building')}>
          <path d="M4 20V9l8-5 8 5v11M9 20v-6h6v6" />
        </Tool>
        <Tool
          label={session.hasFocus ? 'Geschoss des Elements' : 'Geschoss'}
          pressed={session.mode === 'storey'}
          role="radio"
          disabled={!session.hasContext}
          onClick={mode('storey')}
        >
          <path d="M3 12l9-5 9 5-9 5-9-5z" fill={session.mode === 'storey' ? 'currentColor' : 'none'} />
        </Tool>
        <Tool
          label={session.hasContext ? 'Durchsicht: Element im transparenten Geschoss' : 'Nur Element zeigen'}
          pressed={session.mode === 'xray'}
          role="radio"
          disabled={!session.hasFocus}
          onClick={mode('xray')}
        >
          <path d="M3 12l9-5 9 5-9 5-9-5z" strokeDasharray="2 2" />
          <rect x="10" y="10" width="4" height="4" fill="currentColor" stroke="none" />
        </Tool>
      </div>
      <div className="flex flex-col overflow-hidden rounded-md bg-white/95 shadow-md" role="toolbar" aria-label="Blick">
        <Tool label="Draufsicht" onClick={run('Draufsicht', () => session.lookFromAbove())}>
          <rect x="5" y="5" width="14" height="14" rx="1" />
          <path d="M5 12h14M12 5v14" />
        </Tool>
        <Tool label="3D-Ansicht (schräg von oben)" onClick={run('3D-Ansicht', () => session.lookOblique())}>
          <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
          <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
        </Tool>
        <Tool label={`Nach links drehen${turnTarget}`} onClick={run('Drehen', () => session.turn(-TURN_DEGREES))}>
          <path d="M4 12a8 8 0 1 0 2.3-5.7" />
          <path d="M4 4v4h4" />
        </Tool>
        <Tool label={`Nach rechts drehen${turnTarget}`} onClick={run('Drehen', () => session.turn(TURN_DEGREES))}>
          <path d="M20 12a8 8 0 1 1-2.3-5.7" />
          <path d="M20 4v4h-4" />
        </Tool>
        <Tool
          label={section === null ? 'Schnitt: Gebäude horizontal aufschneiden' : 'Schnitt ausschalten'}
          pressed={section !== null}
          onClick={run('Schnitt', () => session.setSectionHeight(section === null ? DEFAULT_SECTION_HEIGHT : null))}
        >
          <path d="M3 14l9 5 9-5" />
          <path d="M3 9l9-5 9 5-9 5-9-5z" strokeDasharray={section === null ? undefined : '2 2'} />
          <path d="M2 11.5h20" />
        </Tool>
      </div>
      {section !== null && (
        <label className="flex w-60 flex-col gap-1 rounded-md bg-white/95 p-2.5 text-xs text-gray-700 shadow-md">
          <span className="flex justify-between">
            <b>Schnitthöhe</b>
            <span className="text-gray-500">{Math.round(section)} %</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={section}
            aria-label="Schnitthöhe in Prozent der Gebäudehöhe"
            onChange={(e) => void session.setSectionHeight(Number(e.target.value)).catch(fail('Schnitt'))}
            className="w-full accent-primary"
          />
          <span className="flex justify-between text-[11px] text-gray-400">
            <span>unten</span>
            <span>oben</span>
          </span>
        </label>
      )}
      <div className="flex flex-col overflow-hidden rounded-md bg-white/95 shadow-md" role="toolbar" aria-label="Werkzeuge">
        <Tool label="Zum Element" disabled={!session.hasFocus} onClick={() => void session.frameElement().catch(fail('Zum Element'))}>
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2.5" fill="currentColor" />
        </Tool>
        <Tool
          label={session.showsDrawings ? 'Achsen und Beschriftungen ausblenden' : 'Achsen und Beschriftungen zeigen'}
          pressed={session.showsDrawings}
          onClick={() => void session.setDrawings(!session.showsDrawings).catch(fail('Achsen umschalten'))}
        >
          <path d="M8 4v16M16 4v16M4 8h16M4 16h16" />
        </Tool>
        <Tool label={fullscreen ? 'Vollbild beenden (Esc)' : 'Vollbild'} pressed={fullscreen} onClick={toggleFullscreen}>
          {fullscreen ? <path d="M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
        </Tool>
        <Tool label="Bedienung" pressed={help} onClick={() => setHelp((h) => !h)}>
          <circle cx="12" cy="12" r="8" />
          <path d="M9.8 9.6a2.3 2.3 0 1 1 3.3 2.1c-.7.3-1.1.9-1.1 1.6v.4M12 16.6v.2" />
        </Tool>
      </div>
      {help && (
        <div role="note" className="w-60 rounded-md bg-white/95 p-2.5 text-xs leading-5 text-gray-700 shadow-md">
          <div><b>Ziehen</b> – drehen um den Punkt unter der Maus</div>
          <div className="text-gray-500">Ruhiger: ↺ ↻ drehen in 45°-Schritten um das Element (nach „Zum Element“).</div>
          <div><b>Mittlere Taste</b> oder <b>Shift + Ziehen</b> – verschieben</div>
          <div><b>Mausrad</b> – zoomen zur Maus hin</div>
          <div><b>Klick</b> – Bauteil auswählen</div>
          <div className="mt-1 text-gray-500">
            <b>Draufsicht</b> und <b>3D-Ansicht</b> wechseln die Blickrichtung, <b>Schnitt</b> schneidet das Gebäude in
            der gewählten Höhe auf.
          </div>
          <div className="mt-1 text-gray-500"><b>Achsen</b> blendet Gebäudeachsen und Beschriftungen des Modells ein.</div>
          <div className="mt-1 text-gray-500">
            Ansicht: <b>Gebäude</b>, <b>Geschoss</b> des Elements oder <b>Durchsicht</b> (Geschoss transparent, wenn das
            Element verdeckt ist).
          </div>
        </div>
      )}
    </div>
  )
}

function Tool({
  label,
  onClick,
  disabled = false,
  pressed,
  role,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  role?: 'radio'
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      role={role}
      aria-pressed={role ? undefined : pressed}
      aria-checked={role ? !!pressed : undefined}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center text-gray-700 hover:bg-gray-100 disabled:cursor-default disabled:text-gray-300 disabled:hover:bg-transparent ${
        pressed ? 'bg-primary/10 text-primary' : ''
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  )
}
