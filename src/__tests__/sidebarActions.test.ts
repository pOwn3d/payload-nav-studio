// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminNav from '../components/AdminNav.js'
import { cacheOwnerKey, useNavPreferences } from '../hooks/useNavPreferences.js'
import type { NavGroupConfig } from '../types.js'

/**
 * `useAuth()` with the contract of Payload's `AuthProvider`: `setUser` takes an
 * auth response `{ user, token, exp }`, anything else logs the user out.
 */
const auth = vi.hoisted(() => ({ user: null as any, listeners: new Set<() => void>() }))
const setAuthUser = (user: unknown) => {
  auth.user = user
  auth.listeners.forEach((listener) => listener())
}

vi.mock('@payloadcms/ui', async () => {
  const { useEffect, useReducer } = await import('react')
  return {
    useAuth: () => {
      const [, rerender] = useReducer((n: number) => n + 1, 0)
      useEffect(() => {
        auth.listeners.add(rerender)
        return () => void auth.listeners.delete(rerender)
      }, [])
      return {
        user: auth.user,
        setUser: (response: any) => setAuthUser(response?.user ?? null),
        fetchFullUser: async () => {
          const { user } = await (await fetch('/api/users/me')).json()
          setAuthUser(user)
          return user
        },
      }
    },
    useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' } } }),
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { language: 'en', fallbackLanguage: 'en' },
    }),
  }
})
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
}))

const group = (id: string, label: string, extra: Partial<NavGroupConfig> = {}): NavGroupConfig => ({
  id,
  title: `${id} group`,
  items: [{ id: label, href: `/admin/collections/${label}`, label, icon: 'box' }],
  ...extra,
})
const defaultNav = [
  group('content', 'Pages'),
  group('archive', 'Legacy', { defaultCollapsed: true }),
]

/** A server that remembers what is saved, as the endpoints do. */
function serve() {
  const stored = { navLayout: null as unknown, collapsedGroups: [] as string[] }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/users/me') return Response.json({ user: { ...auth.user, availability: 'busy' } })
      if (init?.method === 'PATCH') {
        if (url.endsWith('/preferences')) Object.assign(stored, JSON.parse(init.body as string))
        return Response.json({})
      }
      if (url.endsWith('/default-nav')) return Response.json({ defaultNav, navVersion: 1 })
      return Response.json({ ...stored, version: stored.navLayout ? 1 : null })
    }),
  )
  return stored
}

const header = (id: string) => screen.getByRole('button', { name: new RegExp(`${id} group`) })
const shown = (label: string) => screen.queryByText(label) !== null
const renderNav = () => render(React.createElement(AdminNav))

let seq = 100
beforeEach(() => {
  // A new account each time: the nav cache outlives a render, per account.
  auth.user = {
    id: ++seq,
    collection: 'users',
    email: 'admin@example.test',
    availability: 'available',
  }
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  })
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('changing the availability', () => {
  it('leaves the user logged in, with the new value', async () => {
    serve()
    renderNav()

    fireEvent.click(screen.getByRole('button', { name: auth.user.email }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'plugin-admin-nav:busy' }))

    await waitFor(() => expect(auth.user?.availability).toBe('busy'))
    expect(auth.user.id).toBe(seq)
  })
})

describe('a group collapsed by default, for a new user', () => {
  it('opens, and stays open after a reload', async () => {
    const stored = serve()
    renderNav()
    await screen.findByText('Pages')
    expect(shown('Legacy')).toBe(false)

    fireEvent.click(header('archive'))

    expect(shown('Legacy')).toBe(true)
    await waitFor(() => expect(stored.collapsedGroups.length).toBeGreaterThan(0), { timeout: 2000 })

    cleanup()
    sessionStorage.clear()
    auth.user = { ...auth.user, id: ++seq }
    renderNav()
    await waitFor(() => expect(shown('Legacy')).toBe(true))
    expect(shown('Pages')).toBe(true)
  })

  it('closes again', async () => {
    serve()
    renderNav()
    await screen.findByText('Pages')

    fireEvent.click(header('archive'))
    fireEvent.click(header('archive'))

    expect(shown('Legacy')).toBe(false)
  })

  it('does not open because another group is collapsed', async () => {
    serve()
    renderNav()
    await screen.findByText('Pages')

    fireEvent.click(header('content'))

    expect(shown('Pages')).toBe(false)
    expect(shown('Legacy')).toBe(false)
  })
})

describe('saving from another place on the page', () => {
  it('updates the sidebar at once', async () => {
    serve()
    let editor!: ReturnType<typeof useNavPreferences>
    const Editor = () => {
      editor = useNavPreferences('/api/admin-nav', cacheOwnerKey(auth.user))
      return null
    }
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(AdminNav),
        React.createElement(Editor),
      ),
    )
    await screen.findByText('Pages')

    await act(async () => void (await editor.save([group('content', 'Renamed')])))

    expect(shown('Renamed')).toBe(true)
    expect(shown('Pages')).toBe(false)

    await act(async () => void (await editor.reset()))
    expect(shown('Pages')).toBe(true)
  })
})

describe('"Jump to"', () => {
  it('finds an entry of a collapsed group', async () => {
    serve()
    renderNav()
    await screen.findByText('Pages')

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'lega' } })
    expect(shown('Legacy')).toBe(true)
    // Nothing to fold during a search: a click must not change the saved state.
    fireEvent.click(header('archive'))
    expect(shown('Legacy')).toBe(true)

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
    expect(shown('Legacy')).toBe(false)
  })

  it.each(['metaKey', 'ctrlKey'])('opens the rail to reach the field (%s + K)', async (modifier) => {
    localStorage.setItem('admin-nav-rail-collapsed', '1')
    serve()
    renderNav()
    await screen.findByLabelText('Pages')
    expect(screen.queryByRole('searchbox')).toBeNull()

    fireEvent.keyDown(window, { key: 'k', [modifier]: true })

    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
    // The rail stays the user's choice for the next page load.
    expect(localStorage.getItem('admin-nav-rail-collapsed')).toBe('1')
  })
})
