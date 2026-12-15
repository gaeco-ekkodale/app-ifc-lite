// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

/**
 * The props the PluginHost passes to every plugin, app and viewer alike. The host keeps the selection,
 * mirrors it in the URL and shows the matching viewers next to the app. Read them defensively
 * (`selection ?? null`, `select?.(…)`), so a plugin also runs in a host without them.
 */

export type SnackbarContextType = (
  message: string,
  severity?: 'info' | 'success' | 'warning' | 'error',
  options?: unknown,
) => void

export type Selection = { nodeId: string; classification?: string; useCaseId?: string }

export type FileRef = { url: string; format?: string; mimeType?: string; title?: string }

export type PluginProps = {
  showSnackbar?: SnackbarContextType
  /** What is selected, shared by the app and the viewers. */
  selection: Selection | null
  /** Changes the selection; showViewers opens the viewer bar. */
  select: (selection: Selection | null, options?: { showViewers?: boolean }) => void
  /** Shows a file in the matching format viewer (PDF, IFC …). */
  FileViewer: React.ComponentType<{ file: FileRef }>
}

/** A format viewer also gets the file. */
export type ViewerProps = PluginProps & { file?: FileRef }
