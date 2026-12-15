// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { federation } from '@module-federation/vite'
import { ENV_KEYS } from './env.d'

// One remote, three exposed modules, each served by a container of its own from this image (labels
// app.mfe.*): IfcLiteApp (menu entry), IfcLiteViewer (viewer for nodes) and IfcLiteFileViewer (format
// viewer for IFC files). The 3D engine itself is the static IFClite container, framed by them.
export default defineConfig(({ command }) => {
  const define: Record<string, string> = {}

  if (command === 'build') {
    // In every build, whatever its mode: placeholders that the Docker entrypoint replaces.
    ENV_KEYS.forEach((key) => {
      define[`import.meta.env.${key}`] = JSON.stringify(`${key}_PLACEHOLDER`)
    })
  }

  return {
    define,
    plugins: [
      react(),
      federation({
        name: 'ifc-lite',
        // Same path as before, so the app.mfe.entrypointPath label stays valid.
        filename: 'assets/remoteEntry.js',
        exposes: {
          './IfcLiteApp': './src/IfcLiteApp.tsx',
          './IfcLiteViewer': './src/IfcLiteViewer.tsx',
          './IfcLiteFileViewer': './src/IfcLiteFileViewer.tsx',
        },
        // Must match the host (PluginHost): one React, one router, one OIDC context.
        shared: {
          react: { singleton: true },
          'react-dom': { singleton: true },
          'react-router-dom': { singleton: true },
          'react-oidc-context': { singleton: true },
        },
        dts: false,
      }),
    ],
    build: {
      target: 'esnext',
      // Minified like any production bundle; module federation keeps its share scope names.
      rolldownOptions: {
        input: {}, // No entries, so no classic bundle is generated
      },
    },
    server: {
      host: 'localhost',
      port: 3190,
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
    },
  }
})
