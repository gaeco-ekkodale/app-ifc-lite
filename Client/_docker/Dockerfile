# Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
#
# This file is part of the gaeco platform system.
#
# Use of this file is governed by the terms of the license
# in LICENSE.md at the root of this repository.
# Unauthorized copying, modification, distribution, or use of this file,
# via any medium, is strictly prohibited except as expressly permitted
# under that license.

# IFClite micro frontend (module federation remote). Context: Client/.

# Build stage
FROM node:26-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
# Every build injects *_PLACEHOLDER tokens for the ENV_SCHEMA keys (vite.config.ts)
RUN npm run build

# Production stage - same nginx line as the viewer image (Viewer/Dockerfile)
FROM nginx:1.30-alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY _docker/nginx.conf /etc/nginx/conf.d/default.conf

# Replaces the placeholders with the container's environment at start (one image, two menu
# entries: each container gets its own values)
COPY _docker/docker-entrypoint.sh /docker-entrypoint.sh
COPY env.d.ts /app/env.d.ts
RUN chmod +x /docker-entrypoint.sh

# Healthcheck: GET /health (nginx.conf), wired in _docker/docker-compose.yml like the viewer's.
EXPOSE 80

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
