# IFClite for developers

IFClite is one gaeco app with the identity `app-ifc-lite`: a .NET server with its own PostgreSQL, three
plugins from one client image, and a static container that serves the upstream IFClite embed viewer. It
reads the graph and writes nothing.

1. [Architecture](01-architecture.md): server, plugins, embed viewer
2. [Interfaces](02-interfaces.md): REST API, progress hub, access rules, topics read, embed viewer messages
3. [Data model](03-data-model.md): storage, how a node is resolved to models, GlobalId and storey
4. [Configuration](04-configuration.md): package variables, server settings, embed viewer container
5. [Development](05-development.md): server and client alone, the upstream submodule, tests
6. [Upstream bug: embed pointer events](06-upstream-ifc-lite-embed-pointer-events.md): the bug `Viewer/gaeco-embed.css` works around
