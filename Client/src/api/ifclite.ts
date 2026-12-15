// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { useQuery } from '@tanstack/react-query'
import { api } from './client'

/** GET /api/config of the IFClite service. */
export interface ClientConfig {
  /** Origin of the static embed viewer (the SDK frames `${viewerUrl}/v1`). */
  viewerUrl: string
}

/** POST /api/presign: a short-lived URL the viewer loads the IFC from, issued only with read access (BR-04). */
export interface Presigned {
  fileNodeId: string
  url: string
  expiresAt: string
  fileName?: string | null
  etag?: string | null
  mediaType?: string | null
  sourceFormat?: string | null
}

/** An IFC model: the file reference (mont:IfcFileResource) of one upload. */
export interface ModelFile {
  fileNodeId: string
  name: string
}

/** The models of one use case. */
export interface UseCaseModels {
  useCaseId: string
  name: string
  models: ModelFile[]
}

/** GET /api/models: the use cases assigned to the app in which the user may read models. */
export interface ModelOverview {
  /** False while the assigned use cases are not all known yet. */
  listed: boolean
  useCases: UseCaseModels[]
}

/** What a selected node is for the viewer. */
export type NodeKind = 'element' | 'storey' | 'project' | 'building' | 'file'

/** GET /api/nodes/{nodeId}/view: a selected node in its IFC models. */
export interface NodeView {
  useCaseId: string
  nodeId: string
  classification: string
  kind: NodeKind
  /** True: select and frame the GlobalId; false: show the storey (kind storey) or the whole models. */
  focusElement: boolean
  globalId?: string | null
  /** Models are kept while the key stays the same. */
  buildingKey: string
  /** The storey views' IfcBuildingStorey: the node itself if it is one, else the nearest above it. */
  storeyId?: string | null
  models: ModelFile[]
}

/** GET /api/use-cases/{id}/elements/{globalId}: the node of an element picked in the viewer. */
export interface ElementNode {
  useCaseId: string
  nodeId: string
  classification: string
}

const segment = encodeURIComponent

export const getConfig = () => api.get<ClientConfig>('/api/config')

export const presign = (useCaseId: string, fileNodeId: string) => api.post<Presigned>('/api/presign', { useCaseId, fileNodeId })

export const getModels = () => api.get<ModelOverview>('/api/models')

export const getNodeView = (nodeId: string, useCaseId?: string) =>
  api.get<NodeView>(`/api/nodes/${segment(nodeId)}/view${useCaseId ? `?useCaseId=${segment(useCaseId)}` : ''}`)

export const getStoreyGlobalIds = (useCaseId: string, storeyId: string) =>
  api.get<string[]>(`/api/use-cases/${segment(useCaseId)}/storeys/${segment(storeyId)}/global-ids`)

/** `fileNodeId`: the model the element was picked in, which decides when the use case holds the model twice. */
export const getElement = (useCaseId: string, globalId: string, fileNodeId?: string) =>
  api.get<ElementNode>(
    `/api/use-cases/${segment(useCaseId)}/elements/${segment(globalId)}${fileNodeId ? `?fileNodeId=${segment(fileNodeId)}` : ''}`,
  )

/**
 * The configuration, checked: an incomplete server configuration is an error the user sees ("Konfiguration
 * nicht geladen: …") instead of an endless "Viewer wird gestartet" or an empty model list (S7).
 */
export async function getCheckedConfig(): Promise<ClientConfig> {
  const config = await getConfig()
  if (!config?.viewerUrl?.trim()) throw new Error('Der IFClite-Server ist unvollständig konfiguriert (fehlt: viewerUrl).')
  if (!/^https?:\/\/[^/]+/i.test(config.viewerUrl)) throw new Error('Der IFClite-Server liefert keine gültige Adresse für viewerUrl.')
  return config
}

export function useConfig() {
  return useQuery({ queryKey: ['config'], queryFn: getCheckedConfig, staleTime: Infinity })
}
