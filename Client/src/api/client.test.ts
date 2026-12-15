// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, setAccessToken } from './client'
import { getCheckedConfig } from './ifclite'

function stubFetch(body: string, status = 200) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(body || null, { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const authOf = (init?: RequestInit) => (init?.headers as Record<string, string> | undefined)?.Authorization

afterEach(() => {
  vi.unstubAllGlobals()
  setAccessToken(undefined)
})

describe('api client', () => {
  it('sends the token to the IFClite service only, never to another absolute URL', async () => {
    setAccessToken('t-1')
    const fetch = stubFetch('{}')

    await api.get('/api/config')
    await api.get('https://elsewhere.example/x')

    expect(fetch.mock.calls.map(([, init]) => authOf(init))).toEqual(['Bearer t-1', undefined])
  })

  it('returns undefined for an empty 200 instead of failing on JSON', async () => {
    stubFetch('')
    expect(await api.post('/api/x', {})).toBeUndefined()
  })
})

describe('getCheckedConfig', () => {
  it('rejects a server without a viewer address', async () => {
    stubFetch(JSON.stringify({ viewerUrl: '' }))
    await expect(getCheckedConfig()).rejects.toThrow(/fehlt: viewerUrl/)
  })

  it('rejects an address that is not http(s)', async () => {
    stubFetch(JSON.stringify({ viewerUrl: 'viewer' }))
    await expect(getCheckedConfig()).rejects.toThrow(/viewerUrl/)
  })

  it('accepts a complete configuration', async () => {
    stubFetch(JSON.stringify({ viewerUrl: 'https://viewer.example' }))
    expect(await getCheckedConfig()).toEqual({ viewerUrl: 'https://viewer.example' })
  })
})
