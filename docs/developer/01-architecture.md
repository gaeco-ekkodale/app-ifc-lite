# Architecture

IFClite is one gaeco app with the identity `app-ifc-lite`: a .NET server with its own PostgreSQL, three
plugins from one client image, and a static container that serves the upstream IFClite embed viewer.
It reads the graph and writes nothing: no inbox, no graph events. How an app reads the graph in general:
[writing an app](https://github.com/gaeco-ekkodale/gaeco/tree/main/docs/developer/modules).

```text
IFC Importer: per upload mont:IfcFileResource ──isAbout──▶ IfcProject ─…─▶ IfcBuilding ◀── BuildingHasIfcBuilding ── building
                (bucket, objectKey, …)                                      S3 (bucket ifc-files)
ekkodale.gaeco.graph.public.<useCaseId>.current ─┐                                ▲ internal
ekkodale.gaeco.core-use-case.public.usecases ────┼─▶ ifc-lite-server ─────────────┘
ekkodale.gaeco.core-access.public.* ─────────────┘    GET  /api/models, /api/nodes/{id}/view, …
                                                       POST /api/presign {useCaseId, fileNodeId}
PluginHost (selection, viewer bar)                     GET  /api/files/{ticket}  (streams from S3)
  ├─ ifc-lite-client       IfcLiteApp ───────────────────┤
  ├─ ifc-lite-node-viewer  IfcLiteViewer ────────────────┤
  └─ ifc-lite-file-viewer  IfcLiteFileViewer (file from the host)
       └─ iframe ifc-lite-viewer /v1 (embed-sdk, postMessage)
            ADD_MODEL {signed URL of the server}, LOAD_MODEL_BUFFER, SELECT_BY_GUID, FIT_TO_VIEW
```

## Server (`Server/Api`)

| Part | Files | What |
| --- | --- | --- |
| Projections | `Extensions/ServiceExtensions.cs`, `Data/IfcLiteDbContext.cs` | `Gaeco.UseCase.Projection`, `Gaeco.Graph.Projection`, `Gaeco.Access.Projection` into the own database; Kafka login as `app-ifc-lite` (SASL/OAUTHBEARER, scope `kafka`) |
| Use cases | `Graph/ModelGraph.cs` | the use cases assigned to the app in Platform Config (those whose state topics the broker shows it); a use case whose topic it no longer sees is treated as not assigned, its rows stay |
| Rights | `Graph/UserRights.cs` | `groups` claim → group ids → strongest right per property |
| Resolution | `Graph/ModelGraph.cs`, `Graph/ModelRules.cs` | node → IfcProjects → file references, GlobalId, storey; GlobalId → node |
| Endpoints | `Endpoints/ModelEndpoints.cs` | `GET /api/models`, `GET /api/nodes/{nodeId}/view?useCaseId=`, `GET /api/use-cases/{id}/storeys/{storeyId}/global-ids`, `GET /api/use-cases/{id}/elements/{globalId}` |
| Files | `Endpoints/PresignEndpoints.cs`, `Endpoints/FileEndpoints.cs` | `POST /api/presign`, `GET /api/files/{ticket}`, `GET /api/config` (anonymous, no secrets) |
| Rule | `FileReferences/PresignService.cs` | read right, class `mont:IfcFileResource`, bucket allowlist, key check |
| Signature | `Storage/PresignedUrlFactory.cs`, `Storage/ObjectStorage.cs` | ticket (bucket, object, expiry) signed with HMAC-SHA256 and a key of the process; reading from S3 |
| Progress | `Hubs/ProgressHub.cs`, `Services/ProgressBroadcastWorker.cs` | `/hubs/progress`, `ProgressChanged` with `useCases`, `rights`, `graph`, `assigned` |

## Plugins (`Client/`)

One image, three containers, one frontend each (plugin id `app-ifc-lite/<module>`):

| Module | Container, labels | Behaviour |
| --- | --- | --- |
| `IfcLiteApp` | `ifc-lite-client`, `app.mfe.route` | pick an assigned use case, its IFC models below; a click selects the file reference (`select`), the selection in its model on the right |
| `IfcLiteViewer` | `ifc-lite-node-viewer`, `app.mfe.viewer.classifications` (IFC classes, IBPDI building, `mont#IfcFileResource`), `keepMounted` | the selected node in the model of its project |
| `IfcLiteFileViewer` | `ifc-lite-file-viewer`, `app.mfe.viewer.formats: ifc` | an IFC file another app passes on |

- PluginHost props (`src/shared/plugin.ts`) are read defensively; without `select` the app keeps the
  selection itself. An element picked in the model becomes the selection
  (`GET …/elements/{globalId}` → `select`); the camera stays where it is.
- The format viewer reads the file (usually a `blob:` URL of the host page) in the host page and hands
  it to the iframe as a buffer (`LOAD_MODEL_BUFFER`); the iframe runs on another origin.
- The view bar (`src/components/ViewControls.tsx`) only sends existing embed commands (`SHOW_ALL`,
  `ISOLATE`, `SET_COLORS`, `SET_VIEW`, `SET_CAMERA`, `SET_SECTION`, `FIT_TO_VIEW`). After `FIT_TO_VIEW`,
  `Viewer/gaeco-embed-ext.js` zooms out three wheel steps so the element is seen in its room.
- Viewer session (`src/viewer/session.ts`): each model once, a rejected download fetches a new URL once,
  a broken model is reported and skipped; the SDK aborts requests after 30 s, so for large models the
  session waits for `MODEL_LOADED` / `MODEL_ERROR`. Without WebGPU no iframe starts, a message shows.
- Viewer cache (`src/viewer/pool.ts`): when the viewer bar closes or its tab changes, the iframe is
  parked with `moveBefore()` (Chrome/Edge 133+) and comes back with its models; models stay while the
  platform building stays the same. After 10 min unused the viewer is released.
- Full screen (`src/viewer/renderScale.ts`) renders at most 1.3 MP CSS pixels and scales up, so weaker
  GPUs stay smooth.
- Colours come from the host (`--app-color-*`); progress through `src/progress/`.

## Embed viewer (`Viewer/`)

- Builds `external/ifc-lite/apps/viewer-embed` in the image (Node 24, pnpm 10.8.1) and serves it with
  nginx under `/v1`. WASM: the prebuilt `@ifc-lite/wasm` from npm when its exports match the committed
  bindings, else Rust and wasm-pack. The upstream code stays unchanged.
- `inject-gaeco-tags.sh` adds the gaeco tags to the upstream `index.html` at build time:
  `gaeco-embed-guard.js` sets `allowOrigin`/`parentOrigin` to the configured origins before the upstream
  bridge reads them, so a framing host cannot widen the allowlist; `gaeco-embed.css` adds the
  `pointer-events` utilities the embed bundle lacks
  ([upstream bug](06-upstream-ifc-lite-embed-pointer-events.md)); `gaeco-embed-ext.js` adds the context zoom.
- `40-ifclite-config.sh` writes at start: CSP `frame-ancestors` = `IFCLITE_GAECO_ORIGINS`, `connect-src` =
  `'self'` + `IFCLITE_MODEL_ORIGINS` (the IFClite server), COOP `same-origin`, COEP `credentialless`. An
  empty origin list stops the container.
