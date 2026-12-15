# Interfaces

IFClite reads the graph and writes nothing: no inbox, no graph events.

## REST API

JWT bearer with audience `app-ifc-lite` (the plugin token of the PluginHost), except where noted.

| Method | Route | What |
| --- | --- | --- |
| GET | `/api/models` | the use cases assigned to the app with their IFC models (file references), as far as the user may see them |
| GET | `/api/nodes/{nodeId}/view?useCaseId=` | a selected node in its IFC models: file references, GlobalId, storey |
| GET | `/api/use-cases/{id}/storeys/{storeyId}/global-ids` | the GlobalIds of all readable nodes below a storey (at most 3,000) |
| GET | `/api/use-cases/{id}/elements/{globalId}` | the node of an element picked in the viewer |
| POST | `/api/presign` | `{useCaseId, fileNodeId}` → a short-lived signed model URL, only with read right on the file reference |
| GET | `/api/files/{ticket}` | streams the IFC from S3; no token, the signed ticket is the credential |
| GET | `/api/config` | anonymous, no secrets: the address of the embed viewer |

`/hubs/progress` (SignalR, anonymous) sends `ProgressChanged` with `useCases`, `rights`, `graph`,
`assigned`.

Rules:

- A node is visible when one of the user's groups has a right on its classification in the use case; of
  its values only the readable properties count. The structure between element and IfcProject is walked
  without a rights check; only what the user may read comes back. Not readable and not there answer the
  same (`404`).
- Without `useCaseId`, `/view` looks for the node in the first assigned use case (by name) in which the
  user may read it.
- Which object is loaded is decided by the graph (`bucket`, `objectKey` of the file reference), never by
  the caller. Only buckets in `ObjectStorage:AllowedBuckets` (default `ifc-files`), no `..` or leading `/`.
- A model URL is valid `ObjectStorage:UrlTtlSeconds` (default 300 s, 30-3600) and only in this process;
  after a restart the client fetches a new one. The S3 credentials never leave the server and should only
  read `ifc-files`; S3 needs no public route.

## Topics read

Through the projection packages, logged in as `app-ifc-lite` (SASL/OAUTHBEARER, scope `kafka`):
`ekkodale.gaeco.core-use-case.public.usecases` (`Gaeco.UseCase.Projection`),
`ekkodale.gaeco.graph.public.<useCaseId>.current` of the assigned use cases (`Gaeco.Graph.Projection`) and
`ekkodale.gaeco.core-access.public.*` (`Gaeco.Access.Projection`). The file references
(`mont:IfcFileResource`) come from the IFC Importer through the graph.

## Embed viewer

The plugins drive the iframe `ifc-lite-viewer` (`/v1`) with the embed-sdk over `postMessage`:
`ADD_MODEL` with a signed URL of the server, `LOAD_MODEL_BUFFER`, `SELECT_BY_GUID`, `FIT_TO_VIEW` and the
view commands listed in [Architecture](01-architecture.md#plugins-client). Only the configured gaeco
origins may frame and drive it.
