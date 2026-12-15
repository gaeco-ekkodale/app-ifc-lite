// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { NodeInModel } from './components/NodeInModel'
import type { ViewerProps } from './shared/plugin'
import { PluginShell } from './shared/PluginShell'
import { Hint } from './shared/ui'
import './index.css'

/**
 * Exposed module "IfcLiteViewer": a viewer in the viewer bar of the PluginHost (label
 * app.mfe.viewer.classifications: IFC classes, platform buildings, IFC file references). Shows the
 * selected node in the IFC models of its project; an element picked in the model becomes the selection.
 */
export default function IfcLiteViewer(props: Partial<ViewerProps>) {
  const selection = props.selection ?? null
  return (
    <PluginShell>
      {selection ? (
        <NodeInModel selection={selection} onPick={(next) => props.select?.(next)} />
      ) : (
        <Hint>Einen Knoten auswählen, um ihn im IFC-Modell zu sehen.</Hint>
      )}
    </PluginShell>
  )
}
