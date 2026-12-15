// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

import { ReactNode } from 'react'

/** Small cube, the 3D viewer. */
export function CubeIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M8 1.5 14 4.75v6.5L8 14.5 2 11.25v-6.5L8 1.5Z" strokeLinejoin="round" />
      <path d="M2 4.75 8 8l6-3.25M8 8v6.5" strokeLinejoin="round" />
    </svg>
  )
}

export function Hint({ children }: { children: ReactNode }) {
  return <div className="p-4 text-sm text-gray-500">{children}</div>
}

export function ErrorBox({ error, prefix }: { error: unknown; prefix?: string }) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div className="m-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {prefix ? `${prefix}: ` : ''}
      {message}
    </div>
  )
}

/**
 * The loading state of a whole area (viewer start, models being looked up or loaded): centred, with the
 * viewer's cube gently pulsing, a title and an optional line below. Announced once by screen readers.
 */
export function LoadingPanel({ title, detail }: { title: string; detail?: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 px-6 text-center">
      <span className="relative flex h-12 w-12 items-center justify-center" aria-hidden="true">
        <span className="absolute inset-0 animate-ping rounded-xl bg-primary/15 opacity-60 [animation-duration:1.6s]" />
        <span className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
          <CubeIcon className="h-6 w-6" />
        </span>
      </span>
      <span>
        <span className="block text-sm font-medium text-gray-900">{title}</span>
        {detail && <span className="mt-0.5 block text-xs text-gray-500">{detail}</span>}
      </span>
    </div>
  )
}

export function Spinner({ label = 'Lädt…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-4 text-sm text-gray-500" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-primary" />
      {label}
    </div>
  )
}

/** An outlined button like in every gaeco module: flat, rounded, in sentence case. */
export const OUTLINED_BUTTON =
  'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D5DAE3] bg-white px-4 text-sm font-semibold text-gray-900 hover:border-[#9AA3B2] hover:bg-[#F8F9FB] disabled:opacity-50'
