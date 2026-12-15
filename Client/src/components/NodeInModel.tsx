// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { ReactNode, useEffect, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { getElement, getNodeView, getStoreyGlobalIds, useConfig } from '../api/ifclite'
import type { Selection } from '../shared/plugin'
import { ErrorBox, Hint, LoadingPanel } from '../shared/ui'
import { errorText, type StoreyContext, type ViewerSession } from '../viewer/session'
import { useViewerSession } from '../viewer/useViewerSession'
import { Message, PREPARING, StatusBar, ViewerFrame } from './ViewerFrame'

/**
 * The selected node in the IFC models of its project (UC-11 B). The server resolves the node to its
 * models, GlobalId and storey with the user's rights. Follows the selection itself: models already
 * loaded stay, only new ones are added (A5). An element the user picks in the model becomes the focus of
 * the view bar at once and the selection (`onPick`); the view then stays where the user is. A click into
 * empty space returns the view bar to the selected node.
 */
export function NodeInModel({ selection, onPick }: { selection: Selection; onPick?: (selection: Selection) => void }) {
  const config = useConfig()
  const { nodeId, useCaseId: preferred } = selection

  const view = useQuery({
    queryKey: ['view', nodeId, preferred ?? null],
    queryFn: () => getNodeView(nodeId, preferred),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 1,
    // The previous node stays while the next one loads. A loading state instead would take the viewer's
    // container out of the page before the pool can park it, and a new viewer would lose camera and focus.
    placeholderData: keepPreviousData,
  })

  const data = view.data
  const hasModels = (data?.models.length ?? 0) > 0
  const { container, state, retry } = useViewerSession(config.data?.viewerUrl, hasModels)
  const [messages, setMessages] = useState<Message[]>([])
  /** While the first models of a building load into an empty viewer: the centred loading state's detail line. */
  const [firstLoad, setFirstLoad] = useState<string | undefined>(undefined)
  const session = state.status === 'ready' ? state.session : undefined
  const fileKey = data?.models.map((m) => m.fileNodeId).join(',') ?? ''

  // Another session, file set or node starts with no messages; set while rendering, before the effect
  // below loads and shows it.
  const showKey = `${fileKey}|${data?.nodeId ?? ''}|${data?.globalId ?? ''}`
  const [showing, setShowing] = useState<{ session?: ViewerSession; key?: string }>({})
  if (session && data && hasModels && (showing.session !== session || showing.key !== showKey)) {
    setShowing({ session, key: showKey })
    setMessages([])
  }

  const addMessage = (message: Message) => setMessages((current) => [...current.filter((m) => m.text !== message.text), message])
  useEffect(() => session?.onProblem((text) => addMessage({ text, tone: 'warning' })), [session])

  /** GlobalId of the element last handed to the host from a pick; kept here, so a new viewer session still knows it. */
  const picked = useRef<string | undefined>(undefined)
  // Latest props for the session listeners, which are registered once per session.
  const latest = useRef({ onPick, useCaseId: data?.useCaseId })
  useEffect(() => {
    latest.current = { onPick, useCaseId: data?.useCaseId }
  })

  useEffect(() => {
    if (!session) return
    let run = 0
    // Only the user's picks: the session filters the echoes of its own selections (show, storey views).
    const offPick = session.onPick((pick) => {
      const current = ++run
      void (async () => {
        // The view bar works on the picked element at once; the host learns about it once its node is known.
        await session.focusPicked(pick)
        const { onPick: select, useCaseId } = latest.current
        if (!select || !useCaseId) return
        // The model it was picked in decides when the use case holds the same model twice.
        const element = await getElement(useCaseId, pick.globalId, pick.fileNodeId).catch((error: unknown) => {
          // Not in the graph, or not readable for the user: the host's selection stays.
          if (!(error instanceof ApiError && error.status === 404)) throw error
          return undefined
        })
        if (current !== run || session.focusGlobalId !== pick.globalId) return
        if (!element) {
          addMessage({ text: 'Das gewählte Bauteil ist in keinem lesbaren Use Case – die Auswahl bleibt.', tone: 'info' })
          return
        }
        picked.current = pick.globalId
        select({ nodeId: element.nodeId, classification: element.classification, useCaseId: element.useCaseId })
      })().catch((error) => current === run && addMessage({ text: `Auswahl nicht übernommen: ${errorText(error)}`, tone: 'warning' }))
    })
    // A click into empty space: the picked element is no longer the focus; the view bar works on the
    // selected node again, without a camera move.
    const offDeselect = session.onDeselect(() => {
      run++
      if (session.focusIsPicked) {
        void session.focusHome().catch((error) => addMessage({ text: `Fokus nicht zurückgesetzt: ${errorText(error)}`, tone: 'warning' }))
      }
    })
    return () => {
      run++
      offPick()
      offDeselect()
    }
  }, [session])

  useEffect(() => {
    if (!session || !data || !hasModels) return
    let cancelled = false
    const sources = data.models.map((m) => ({ useCaseId: data.useCaseId, fileNodeId: m.fileNodeId, name: m.name }))

    // The storey (selected or the element's), resolved once per storey (AB#10133).
    const storeyId = data.storeyId
    const storey: StoreyContext | undefined = storeyId
      ? { key: storeyId, load: () => getStoreyGlobalIds(data.useCaseId, storeyId) }
      : undefined

    /** The selected node as the viewer's focus (only its storey for a storey, all models for a project, building or file). */
    const showNode = async (): Promise<Message[]> => {
      try {
        if (!data.focusElement) {
          if (data.kind === 'storey' && storey) {
            return (await session.showStorey(storey)) ? [] : [{ text: 'Geschoss in keinem geladenen Modell gefunden.', tone: 'warning' }]
          }
          await session.overview()
          return []
        }
        if (!data.globalId) {
          await session.overview()
          return [{ text: 'Das Element hat keine IFC-GlobalId und kann im Modell nicht gezeigt werden.', tone: 'warning' }]
        }
        // Picked in the model and handed to the host: it is selected and on screen, the camera stays. A viewer
        // created anew in between gets the picked element as its focus, also without a camera move.
        const handedBack = picked.current === data.globalId
        picked.current = undefined
        if (session.focusGlobalId === data.globalId || (handedBack && (await session.adopt(data.globalId, storey)))) {
          session.adoptFocusAsHome(storey)
          return []
        }
        return (await session.show(data.globalId, storey)) ? [] : [{ text: 'Element in keinem geladenen Modell gefunden.', tone: 'warning' }]
      } catch (error) {
        return [{ text: `Element nicht angezeigt: ${errorText(error)}`, tone: 'error' }]
      }
    }

    void (async () => {
      // Entering another building unloads the previous one, so what is pending is known only afterwards.
      await session.enterBuilding(data.buildingKey)
      if (cancelled) return
      const pending = sources.filter((s) => !session.isLoaded(s.fileNodeId))
      const what = `${pending.length === 1 ? 'Modell wird' : `${pending.length} Modelle werden`} geladen…`
      // Nothing on screen yet: the centred loading state; models added to a shown building: a hint at the side.
      if (pending.length > 0 && pending.length === sources.length) setFirstLoad(what)
      else if (pending.length > 0) setMessages([{ text: what, tone: 'info' }])
      const report = await session.ensureModels(sources, () => cancelled)
      if (cancelled) return
      const next: Message[] = report.failed.map((f) => ({ text: `Modell nicht geladen – ${f.message}`, tone: 'error' as const }))
      if (report.loaded.length > 0) next.push(...(await showNode()))
      if (cancelled) return
      setFirstLoad(undefined)
      setMessages(next)
    })().catch((error) => {
      if (cancelled) return
      setFirstLoad(undefined)
      setMessages([{ text: `Modelle nicht geladen: ${errorText(error)}`, tone: 'error' }])
    })
    return () => {
      cancelled = true
      setFirstLoad(undefined)
    }
    // fileKey and the node identify what has to be shown; data changes identity with every fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, fileKey, data?.nodeId, data?.globalId])

  const centred = (content: ReactNode) => <div className="flex min-h-[420px] flex-1 items-center justify-center bg-white">{content}</div>
  if (config.isLoading || view.isLoading) return centred(<LoadingPanel title={PREPARING} detail="Modelle werden gesucht…" />)
  if (config.error) return <ErrorBox error={config.error} prefix="Konfiguration nicht geladen" />
  // Only without data: a failed refetch (the progress hub refetches after new graph events) keeps the viewer.
  if (!data) {
    if (view.error instanceof ApiError && view.error.status === 404) {
      return <Hint>Diesen Knoten gibt es in keinem Use Case, den du lesen darfst.</Hint>
    }
    return <ErrorBox error={view.error ?? new Error('Keine Antwort')} prefix="Knoten nicht aufgelöst" />
  }
  if (!hasModels) return <Hint>Für diesen Knoten gibt es kein 3D-Modell (keine IFC-Datei am Projekt).</Hint>

  const shown = view.error
    ? [...messages, { text: `Ansicht nicht aktualisiert: ${errorText(view.error)}`, tone: 'warning' as const }]
    : messages
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewerFrame
        container={container}
        state={state}
        retry={retry}
        loading={firstLoad}
        overlay={<StatusBar messages={shown} onDismiss={(m) => setMessages((current) => current.filter((c) => c.text !== m.text))} />}
      />
    </div>
  )
}
