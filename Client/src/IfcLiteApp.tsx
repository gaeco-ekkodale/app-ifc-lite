// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getModels } from './api/ifclite'
import { NodeInModel } from './components/NodeInModel'
import IfcLiteProgress from './progress/IfcLiteProgress'
import type { PluginProps, Selection } from './shared/plugin'
import { PluginShell } from './shared/PluginShell'
import { ErrorBox, Hint, Spinner } from './shared/ui'
import './index.css'

/** Classification of the file references the IFC importer writes per upload. */
const IFC_FILE_RESOURCE = 'https://gaeco.ekkodale.com/ontology/mont#IfcFileResource'

/**
 * Exposed module "IfcLiteApp", the menu entry of the PluginHost: the published IFC models of a use case
 * assigned to the app, chosen by the user (the only one is chosen by itself), and the selected node in its
 * models. Choosing a model selects its file reference in the host, so the viewers of other apps follow; an
 * element picked in the model becomes the selection. Without a host selection the app keeps its own.
 */
export default function IfcLiteApp(props: Partial<PluginProps>) {
  return (
    <PluginShell>
      <ModelsPage selection={props.selection ?? null} select={props.select} />
      <IfcLiteProgress />
    </PluginShell>
  )
}

function ModelsPage({ selection: hostSelection, select }: { selection: Selection | null; select?: PluginProps['select'] }) {
  const models = useQuery({ queryKey: ['models'], queryFn: getModels })
  // A host without a selection prop: the app keeps the selection itself.
  const [ownSelection, setOwnSelection] = useState<Selection | null>(null)
  const selection = select ? hostSelection : ownSelection
  const choose = (next: Selection) => (select ? select(next) : setOwnSelection(next))

  // The user's choice, else the use case of the selection, else the only one.
  const [chosenId, setChosenId] = useState<string | null>(null)
  const useCases = models.data?.useCases ?? []
  const offered = (id?: string | null) => useCases.find((u) => u.useCaseId === id)
  const useCase = offered(chosenId) ?? offered(selection?.useCaseId) ?? (useCases.length === 1 ? useCases[0] : undefined)
  const listing = models.data && !models.data.listed && useCases.length === 0

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-r border-gray-200 bg-white">
        <header className="border-b border-gray-100 px-4 py-3">
          <h1 className="text-sm font-semibold">IFClite – IFC-Modelle</h1>
          <p className="text-xs text-gray-500">Veröffentlichte IFC-Modelle im Browser (WebGPU)</p>
        </header>
        {(models.isLoading || listing) && <Spinner label={listing ? 'Use Cases werden ermittelt…' : 'IFC-Modelle werden gesucht…'} />}
        {models.error && <ErrorBox error={models.error} prefix="IFC-Modelle nicht geladen" />}
        {models.data && !listing && useCases.length === 0 && (
          <Hint>Kein Use Case dieser App, in dem du IFC-Modelle lesen darfst.</Hint>
        )}
        {useCases.length > 1 && (
          <label className="block border-b border-gray-100 px-4 py-2 text-xs text-gray-500">
            Use Case
            <select
              className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900"
              value={useCase?.useCaseId ?? ''}
              onChange={(event) => setChosenId(event.target.value)}
            >
              {!useCase && (
                <option value="" disabled>
                  Use Case wählen…
                </option>
              )}
              {useCases.map((u) => (
                <option key={u.useCaseId} value={u.useCaseId}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {useCases.length > 1 && !useCase && <Hint>Einen Use Case wählen, um seine IFC-Modelle zu sehen.</Hint>}
        {useCase && (
          <section>
            {useCases.length === 1 && (
              <h2 className="bg-light px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{useCase.name}</h2>
            )}
            {useCase.models.length === 0 && <Hint>Keine veröffentlichten IFC-Modelle in diesem Use Case, die du lesen darfst.</Hint>}
            <ul>
              {useCase.models.map((model) => (
                <li key={model.fileNodeId} className="border-b border-gray-100">
                  <button
                    type="button"
                    className={`w-full truncate px-4 py-2 text-left text-sm hover:bg-primary/5 ${
                      selection?.nodeId === model.fileNodeId ? 'bg-primary/7 font-semibold text-primary' : ''
                    }`}
                    onClick={() => choose({ nodeId: model.fileNodeId, classification: IFC_FILE_RESOURCE, useCaseId: useCase.useCaseId })}
                  >
                    {model.name}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        {selection ? (
          // A selection without a use case is looked up in the chosen one first.
          <NodeInModel selection={selection.useCaseId ? selection : { ...selection, useCaseId: useCase?.useCaseId }} onPick={choose} />
        ) : (
          <Hint>Ein Modell links wählen oder einen Knoten in einer anderen App auswählen.</Hint>
        )}
      </main>
    </div>
  )
}
