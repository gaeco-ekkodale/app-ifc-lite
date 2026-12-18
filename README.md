<div align="center">
  <img src="https://raw.githubusercontent.com/gaeco-ekkodale/.github/main/assets/gaeco_logo_horizontal_color.png" width="200" alt="gaeco logo">

  # app-ifc-lite

  <em>Fast browser IFC viewer (IFClite, WebGPU) that shows a selected gaeco element in its published IFC models.</em>

  [![License](https://img.shields.io/badge/license-fair--code-blue.svg)](LICENSE.md)
  [![Version](https://img.shields.io/github/v/release/gaeco-ekkodale/app-ifc-lite)](../../releases)

  [gaeco-ekkodale Organization](https://github.com/gaeco-ekkodale) · [All Repos](https://github.com/orgs/gaeco-ekkodale/repositories)
</div>

---

gaeco (Graphs for Architecture, Engineering, Construction, Operations) is an event-driven microservice platform for BIM data management. It translates external building-industry standards (IFC, IBPDI, Brick Schema, ASHRAE 223 and others) into a shared, versioned classification and relationship model (Guideline + Ontology) and exposes consistent, graph-based building data (Instance) across use cases and departments — without forcing every consumer onto one rigid schema. Built for organizations managing building/portfolio data across disconnected departmental systems (construction, facilities management, leasing, accounting) that need automatic, reliable data propagation instead of manual, error-prone hand-offs.

> This project is licensed under the [Source Available](LICENSE.md). Source code is viewable and usable; commercial use is restricted.

---

## What it does

IFClite opens the published IFC models of a building in the browser with
[IFClite](https://github.com/LTplus-AG/ifc-lite) (LTplus AG, MPL-2.0, Rust/WebAssembly and WebGPU) and
shows a selected element in them, selected and framed. It brings a menu entry, a viewer "3D (IFClite)"
for the viewer bar and a format viewer for IFC files other apps pass on. The server reads the use cases,
their graph and the access rights, finds the file references the IFC Importer writes per upload
(`mont:IfcFileResource`) and streams the files from the platform's S3 storage after a read-right check.
IFClite writes nothing to the graph.

## How it runs

IFClite is an app of the gaeco platform. Start the platform first
([quick start](https://github.com/gaeco-ekkodale/gaeco)); the AppOrchestrator installs the package in
`_docker/`. It needs the [app-ifc-importer](https://github.com/gaeco-ekkodale/app-ifc-importer) for
the models and a browser with WebGPU. What the package contains: [_docker/README.md](_docker/README.md).

## Develop locally

Requirements: Docker, .NET 10 SDK, Node 26, a running local gaeco platform with the PlatformConfig
Server in local mode, and a NuGet source with the `Gaeco.*` packages.

1. Clone with the submodule `external/ifc-lite` (the upstream viewer, pinned and unchanged):

   ```bash
   git clone --recurse-submodules --shallow-submodules https://github.com/gaeco-ekkodale/app-ifc-lite
   git submodule update --init --depth 1      # in an existing clone
   ```

2. Copy `_docker/nuget.config.example` to `_docker/nuget.config` (build secret of the server image)
   and enter a GitHub token with `read:packages`: the `Gaeco.*` packages come from GitHub Packages.
3. Run `start.bat` in the repository root:

   | Command | What it does |
   | --- | --- |
   | `start.bat 1 [channel]` | starts the app from images |
   | `start.bat 2` | builds the images from local source and starts the app |
   | `start.bat 3` | builds the images, starts nothing |
   | `start.bat nobuild` | mode 1 with the tags in `_docker/.env` |

   The channel picks the images of mode 1: `1` latest-dev, `2` latest-test, `3` latest, `4` the tags in
   `_docker/.env`. `.env.example` sets `IMAGE_BASE_PATH=local`, so build first (mode 2). Modes 1 and 2
   offer a clean start, which deletes the app's data. A missing `_docker/.env` is created from
   `.env.example`.

| Service | Local address |
| --- | --- |
| App in the PluginHost | http://localhost:5000/ifclite |
| Server (`ifc-lite-server`) | http://localhost:5690, e.g. `/api/config` |
| App, viewer, format viewer (remotes) | http://localhost:3190, :3191, :3192 |
| Embed viewer page (`ifc-lite-viewer`) | http://localhost:5196/v1 |
| PostgreSQL (`ifc-lite-postgres`) | localhost:5489 |

Tests: `dotnet test Gaeco.IfcLite.sln`; in `Client/`: `npm test -- --run`, `npm run lint`,
`npm run build`.

## Documentation

- [docs/user/](docs/user/README.md): the app, the viewer, view controls
- [docs/developer/](docs/developer/README.md): [architecture](docs/developer/01-architecture.md),
  [interfaces](docs/developer/02-interfaces.md), [data model](docs/developer/03-data-model.md),
  [configuration](docs/developer/04-configuration.md), [development](docs/developer/05-development.md)
- [docs/developer/06-upstream-ifc-lite-embed-pointer-events.md](docs/developer/06-upstream-ifc-lite-embed-pointer-events.md):
  the upstream bug `Viewer/gaeco-embed.css` works around
- Platform: [user guide](https://github.com/gaeco-ekkodale/gaeco/tree/main/docs/user),
  [writing an app](https://github.com/gaeco-ekkodale/gaeco/tree/main/docs/developer/modules)

## License

Own code: [Source Available](LICENSE.md). Security: [SECURITY.md](SECURITY.md). The upstream files in
`external/ifc-lite` stay MPL-2.0 (source: the pinned commit on GitHub); the viewer image ships the
license text as `LICENSE-ifc-lite.txt`.
