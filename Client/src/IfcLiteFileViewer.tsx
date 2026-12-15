// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { FileInModel } from './components/FileInModel'
import type { ViewerProps } from './shared/plugin'
import { PluginShell } from './shared/PluginShell'
import { Hint } from './shared/ui'
import './index.css'

/**
 * Exposed module "IfcLiteFileViewer": the format viewer for IFC files (label app.mfe.viewer.formats
 * "ifc"). The PluginHost renders it for a FileRef another app passes to its FileViewer.
 */
export default function IfcLiteFileViewer(props: Partial<ViewerProps>) {
  return (
    <PluginShell>
      {props.file?.url ? <FileInModel key={props.file.url} file={props.file} /> : <Hint>Keine IFC-Datei angegeben.</Hint>}
    </PluginShell>
  )
}
