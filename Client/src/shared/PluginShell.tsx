// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { ReactNode, useContext } from 'react'
import { AuthContext } from 'react-oidc-context'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setAccessToken } from '../api/client'

/**
 * What the exposed module needs around it: a query cache and the user's access token for the API.
 *
 * The host (PluginHost) renders each plugin inside its own react-oidc-context AuthProvider, with a
 * token exchanged for that plugin's Keycloak client (POST plugins/{clientId}/token, done by the
 * host). The context is read directly instead of via useAuth(), which throws without a provider -
 * StandaloneApp runs without one when no Keycloak is configured.
 */
/**
 * One cache per page, shared by every mount and every exposed module (AB#10133): the hosts rebuild a node
 * viewer when the side pane closes or another viewer tab is chosen, and a cache per mount fetched the whole
 * graph again each time. Not per mount also means not per OIDC change (sign-in, silent renew).
 */
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
})

/** The user the cached data was read for; another user must not see it (the graph is read with their rights). */
let cachedFor: string | undefined

/** Clears the cache when another user signs in. */
function switchUser(user: string | undefined) {
  if (user && cachedFor && user !== cachedFor) queryClient.clear()
  if (user) cachedFor = user
}

export function PluginShell({ children }: { children: ReactNode }) {
  const auth = useContext(AuthContext)

  // Set during render, not in an effect: the first queries of the children start in the same
  // commit and must already carry the token. A shell without an auth provider (StandaloneApp
  // without Keycloak) leaves the token of the others alone.
  if (auth) {
    switchUser(auth.user?.profile?.sub)
    setAccessToken(auth.user?.access_token)
  }

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex h-full w-full flex-col overflow-hidden bg-light text-gray-900">{children}</div>
    </QueryClientProvider>
  )
}
