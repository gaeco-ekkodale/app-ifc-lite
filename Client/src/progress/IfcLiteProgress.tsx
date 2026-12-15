// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { HttpTransportType, HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { API_BASE } from '../api/client'
import ProgressSnackbar from './ProgressSnackbar'
import { formatCount, GERMAN_PROGRESS_TEXTS, type ProgressActivity } from './progressBoard'

/** One stream of the server's progress hub (Server/Api/Hubs/ProgressHub.cs). */
export type ProgressStream = {
  source: string
  pending: number
  /** The saved read position of the projection. */
  applied: number
  subjectId: string | null
  retrying: boolean
  rereading: boolean
}

type Source = {
  name: string
  done: string
  kind: ProgressActivity['kind']
  /** True when applied counts what is done; otherwise it is a read position. */
  counts?: boolean
  /** True when the numbers mean nothing to the user. */
  plain?: boolean
  /** Queries that show what the stream brings, refetched once it is through. */
  refetch: string[]
}

const SOURCES: Record<string, Source> = {
  graph: { name: 'Graph wird gelesen', done: 'Graph gelesen', kind: 'consume', refetch: ['models', 'view'] },
  rights: { name: 'Zugriffsrechte werden gelesen', done: 'Zugriffsrechte gelesen', kind: 'consume', refetch: ['models', 'view'] },
  useCases: { name: 'Use Cases werden gelesen', done: 'Use Cases gelesen', kind: 'consume', refetch: ['models', 'view'] },
  // pending 1 until the use cases assigned to the app are all known, applied their number.
  assigned: { name: 'Zugeordnete Use Cases werden ermittelt', done: 'Zugeordnete Use Cases ermittelt', kind: 'consume', plain: true, refetch: ['models', 'view'] },
}

const isBusy = (stream: ProgressStream) => stream.pending > 0 || stream.rereading || stream.retrying

const activityOf = (stream: ProgressStream, source: Source): ProgressActivity => {
  const counted = source.plain
    ? {}
    : source.counts
      ? { detail: `${formatCount(stream.pending, 'de-DE')} in Arbeit` }
      : { left: stream.pending, position: stream.applied }
  if (stream.retrying)
    return { id: stream.source, kind: source.kind, title: `${source.name} – hängt`, detail: 'Wird wiederholt', error: true }
  return {
    id: stream.source,
    kind: source.kind,
    title: stream.rereading ? `${source.name} (von vorn)` : source.name,
    doneTitle: source.done,
    ...counted,
  }
}

/**
 * What the IFClite server works on, from its own progress hub: the projections it reads. Web sockets
 * only, without credentials: the hub carries counts only. Once a stream is through, the queries that
 * show it are refetched.
 */
export default function IfcLiteProgress() {
  const queryClient = useQueryClient()
  const [activities, setActivities] = useState<ProgressActivity[]>([])
  const seen = useRef(new Map<string, ProgressStream>())

  useEffect(() => {
    let abandoned = false
    const connection = new HubConnectionBuilder()
      .withUrl(`${API_BASE}/hubs/progress`, { withCredentials: false, transport: HttpTransportType.WebSockets })
      .configureLogging(LogLevel.Warning)
      .withAutomaticReconnect()
      .build()

    connection.on('ProgressChanged', (streams: ProgressStream[]) => {
      const next: ProgressActivity[] = []
      for (const stream of streams) {
        const source = SOURCES[stream.source]
        if (!source) continue
        const previous = seen.current.get(stream.source)
        seen.current.set(stream.source, stream)
        if (isBusy(stream)) {
          next.push(activityOf(stream, source))
          continue
        }
        if (previous && (isBusy(previous) || previous.applied !== stream.applied))
          for (const key of source.refetch) void queryClient.invalidateQueries({ queryKey: [key] })
      }
      setActivities(next)
    })

    connection.start().catch((error) => {
      // Stopping a connection that is still starting rejects the start.
      if (!abandoned) console.error('IFClite progress unavailable:', error)
    })

    return () => {
      abandoned = true
      void connection.stop().catch(() => undefined)
    }
  }, [queryClient])

  return <ProgressSnackbar activities={activities} texts={GERMAN_PROGRESS_TEXTS} locale="de-DE" />
}
