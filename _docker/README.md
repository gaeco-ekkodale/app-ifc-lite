# IFClite

Fast browser IFC viewer for published IFC models, based on [IFClite](https://github.com/LTplus-AG/ifc-lite)
(LTplus AG, MPL-2.0, WebAssembly + WebGPU). Select a building element in gaeco and see it selected and zoomed to in
the IFC models of its project, or open an IFC file another app passes on.

## Contents

| Container | Purpose |
| --- | --- |
| `ifc-lite-server` | Reads the use cases, the graph of their state topics and the access rights into its own database, resolves a selected node to its IFC models with the user's rights and streams the IFC files from gaeco-s3 through short-lived signed URLs. Writes nothing to the graph. |
| `ifc-lite-postgres` | The server's PostgreSQL 18. |
| `ifc-lite-viewer` | Static IFClite embed viewer (upstream `apps/viewer-embed`, unchanged), the render engine the plugins frame. Only the configured gaeco origins may frame and drive it. |
| `ifc-lite-client` | Plugin with the menu entry "IFClite": the IFC models of the use cases and the selected node in its models. |
| `ifc-lite-node-viewer` | Viewer "3D (IFClite)" in the PluginHost's viewer bar for IFC classes, platform buildings and IFC file references. |
| `ifc-lite-file-viewer` | Format viewer "IFC (IFClite)" for IFC files other apps pass on. |

## Requirements

- The IFC importer with file references (`mont:IfcFileResource`, model `mont-ifcfile` in its package).
- A use case assigned to `app-ifc-lite` (PlatformConfig) in which the users' groups may read `mont:IfcFileResource`
  and the IFC classes (AccessService).
- An S3 key for gaeco-s3 that can read the bucket `ifc-files`.
- Browsers with WebGPU (current Chrome, Edge, Safari 26+). Without WebGPU the viewer shows a message.

## Configuration

The server is `https://ifclite.api.DOMAIN`, the embed viewer `https://ifclite-viewer.DOMAIN`. Only the gaeco shell
(`https://PLUGINHOST_CLIENT_HOSTNAME`) may frame and drive the viewer; locally also the app plugin on port 3190.
The viewer loads models only from the IFClite server; gaeco-s3 needs no public route.
The package asks for the allowed buckets (`IFCLITE_S3_BUCKETS`, default `ifc-files`). The lifetime of a signed URL
(300 s) is in `appsettings.json`. The use cases the app reads are the ones the admin assigns to `app-ifc-lite` in
PlatformConfig; the user chooses among them in the app.
The secret of the client `app-ifc-lite` (`KEYCLOAK_CLIENT_SECRET`) is generated; the platform host creates the client
with it (label `app.client.secret`).

## Licenses

IFClite is MPL-2.0; its source is the pinned upstream commit, the license text ships in the viewer image
(`/LICENSE-ifc-lite.txt`).

Documentation: https://github.com/gaeco-ekkodale/app-ifc-lite/tree/main/docs
