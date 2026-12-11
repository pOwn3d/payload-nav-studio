// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AdminNav from '../components/AdminNav.js'

const user = { id: 1, collection: 'admins', email: 'admin@example.test', availability: 'available' }
const translation = { t: (key: string) => key, i18n: { language: 'en', fallbackLanguage: 'en' } }

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' } } }),
  useAuth: () => ({ user, setUser: vi.fn() }),
  useTranslation: () => translation,
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', async () => {
  const { createElement } = await import('react')
  return { default: ({ prefetch: _prefetch, ...props }: any) => createElement('a', props) }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('availability change from the sidebar', () => {
  it('updates the account in the collection it belongs to', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(React.createElement(AdminNav))

    fireEvent.click(screen.getByRole('button', { name: user.email }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'plugin-admin-nav:busy' }))

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit)?.method === 'PATCH')).toBe(
        true,
      ),
    )
    const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'PATCH')!
    expect(patch[0]).toBe('/api/admins/1')
  })
})
