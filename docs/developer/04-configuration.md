# Configuration

Package variables (`_docker/.env.schema.yaml`; the AppOrchestrator asks for them, `.env.example` has
local defaults):

| Variable | Meaning |
| --- | --- |
| `DOMAIN` | domain of the environment; the server is `ifclite.api.DOMAIN`, the embed viewer `ifclite-viewer.DOMAIN` |
| `PLUGINHOST_CLIENT_HOSTNAME` | the shell; the only origin that may frame and drive the embed viewer |
| `KAFKA_ADDRESS`, `KEYCLOAK_URL`, `KEYCLOAK_SERVER_HOSTNAME`, `KEYCLOAK_REALM` | the platform: broker and Keycloak inside the Docker network, the issuer of the user tokens |
| `KEYCLOAK_CLIENT_SECRET` | secret of `app-ifc-lite`, generated; the platform creates the client with it (label `app.client.secret`) |
| `S3_ADDRESS`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | the platform's object storage, internal; the key should only read `ifc-files` |
| `IFCLITE_S3_BUCKETS` | buckets models may be loaded from (default `ifc-files`) |
| `IFCLITE_POSTGRES_PASSWORD` | database password |
| `IFCLITE_MOUNT_ROUTE` | route of the menu entry (default `/ifclite`) |
| `IMAGE_BASE_PATH`, `IFCLITE_SERVER_TAG`, `IFCLITE_CLIENT_TAG`, `IFCLITE_VIEWER_TAG` | images |

Server settings (environment, `__` for nesting):

| Key | Meaning |
| --- | --- |
| `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET` | the client `app-ifc-lite`: Kafka login and the audience of the plugin tokens |
| `Kafka__Address`, `Kafka__TokenEndpoint` | broker and token endpoint of the Kafka login |
| `Keycloak__ServerUrl`, `Keycloak__Realm`, `Keycloak__Authority` | where metadata and keys come from, and the issuer the tokens carry |
| `Database__Host`, `__Port`, `__Name`, `__User`, `__Password` | PostgreSQL of the app |
| `ObjectStorage__ServiceUrl`, `__AccessKey`, `__SecretKey`, `__AllowedBuckets`, `__UrlTtlSeconds` | S3 and the lifetime of a model URL (default 300 s, 30-3600) |
| `FileReference__Classifications` | the class of a file reference (default `mont#IfcFileResource`) |
| `Viewer__ViewerUrl` | origin of the embed viewer, handed to the client by `/api/config` |

Embed viewer container: `IFCLITE_GAECO_ORIGINS` (origins that may frame and drive it, required),
`IFCLITE_MODEL_ORIGINS` (origins it may load models from: the IFClite server, required) and
`IFCLITE_ALLOW_HTTP` (`true` accepts plain `http://` origins on any host; local package only, otherwise
only `https://`, `http://localhost` and `http://127.0.0.1`).
