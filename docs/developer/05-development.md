# Development

Cloning with the submodule and running the package with `start.bat`: [README](../../README.md#develop-locally).

## Server and client alone

```bash
cd Server/Api && dotnet run          # http://localhost:5690; appsettings.Development.json: broker localhost:9092, Keycloak localhost:9345
cd Client && npm ci && npm run dev   # http://localhost:3190
```

The client needs the server and the embed viewer (`http://localhost:5196/v1`, from `start.bat`).

## The upstream submodule

`external/ifc-lite` is [LTplus-AG/ifc-lite](https://github.com/LTplus-AG/ifc-lite), pinned to commit
`828740c6b05b9ebcbe0db25619a324c7abc00f11` and never changed. The CI build checks that the submodule is
on the pinned commit without local changes, and that `@ifc-lite/embed-sdk` and `@ifc-lite/embed-protocol`
in `Client/package.json` have the versions of the submodule. To move to a new upstream commit, update the
submodule and the two packages together and check that the viewer image still builds
(`inject-gaeco-tags.sh` stops when the upstream `index.html` no longer has exactly one `</head>`).

## Tests

| Where | Run | Content |
| --- | --- | --- |
| `Server/Api.Tests` | `dotnet test Gaeco.IfcLite.sln` | presign rules, resolution, tickets, assigned use cases, HTTP endpoints |
| `Client/src/**/*.test.ts` | `npm test -- --run` | viewer session, viewer cache, API client |
| `Viewer/smoke-test.sh` | `sh Viewer/smoke-test.sh <viewer image>` | starts throw-away viewer containers: health, CSP with the configured origins, refusal of missing or plain-http origins |

`tools/e2e/` holds a Playwright end-to-end test written against an earlier setup (models loaded through
presigned S3 URLs, the InstanceService graph API); it does not run against the current stack.
