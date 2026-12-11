// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminNav from '../components/AdminNav.js'
import { NavCustomizer } from '../components/NavCustomizer.js'
import { NavUserProfile } from '../components/NavUserProfile.js'
import { getIconPath } from '../icons.js'
import { adminNavPlugin } from '../plugin.js'
import type { NavGroupConfig } from '../types.js'

const auth = {
  user: { id: 1, collection: 'users', availability: 'available' },
  setUser: vi.fn(),
  fetchFullUser: vi.fn(),
}
const translation = {
  t: (key: string) => key,
  i18n: { language: 'en', fallbackLanguage: 'en' },
}
const routes = { admin: '/admin', api: '/api' }

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => auth,
  useConfig: () => ({ config: { routes } }),
  useTranslation: () => translation,
}))
vi.mock('next/navigation', () => ({
  usePathname: () => routes.admin,
  useSearchParams: () => new URLSearchParams(),
}))

const nav = (icon = 'box'): NavGroupConfig[] => [
  {
    id: 'content',
    title: 'Content',
    items: [{ id: 'pages', href: '/admin/collections/pages', label: 'Pages', icon }],
  },
]

/** Stand-in server, recording the URLs asked for. */
function serve({ status, icon }: { status?: number; icon?: string } = {}) {
  const urls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url)
      if (status) return Response.json({ error: 'nope' }, { status })
      if (url.endsWith('/default-nav')) {
        return Response.json({ defaultNav: nav(icon), navVersion: 1 })
      }
      if (url.endsWith('/preferences')) {
        return Response.json({ navLayout: null, version: null, collapsedGroups: [] })
      }
      return Response.json({})
    }),
  )
  return urls
}

// The rules that hide Payload's own navigation, read from the published sheet.
const css = readFileSync(path.join(__dirname, '../styles/admin-nav.css'), 'utf-8')
const hidingSelectors = css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('}')
  .map((block) => block.split('{'))
  .filter(([head, body]) => head!.includes('[data-admin-nav') && /display:\s*none/.test(body ?? ''))
  .flatMap(([head]) => head!.split(',').map((selector) => selector.trim()))
  .filter((selector) => selector.includes('~'))

/** The sidebar followed by what Payload renders next to it. */
const renderWithNative = (props: { basePath?: string } = {}) =>
  render(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(AdminNav, props),
      React.createElement('div', { className: 'nav-group' }, 'native group'),
      React.createElement('a', { className: 'browse-by-folder-button' }, 'Browse by folder'),
    ),
  )

const isHidden = (text: string) =>
  hidingSelectors.some((selector) => screen.getByText(text).matches(selector))

beforeEach(() => {
  // A new account each time: the nav cache outlives a render, per account.
  auth.user = { ...auth.user, id: auth.user.id + 1 }
  Object.assign(routes, { admin: '/admin', api: '/api' })
  // Node's own `localStorage` global shadows jsdom's: give the browser one back.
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
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("Payload's own navigation", () => {
  it('is hidden once the plugin has a menu to show instead', async () => {
    serve()
    renderWithNative()

    await screen.findByText('Pages')
    expect(isHidden('native group')).toBe(true)
  })

  it.each([500, 429])('comes back when the menu cannot be loaded (%i)', async (status) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    // A rail left collapsed in this browser must not squeeze it either.
    localStorage.setItem('admin-nav-rail-collapsed', '1')
    serve({ status })
    const { container } = renderWithNative()

    await waitFor(() => expect(isHidden('native group')).toBe(false))
    expect(container.querySelector('.admin-nav--rail')).toBeNull()
  })

  it('keeps its "Browse by folder" button, which the plugin does not replace', async () => {
    serve()
    renderWithNative()

    await screen.findByText('Pages')
    expect(isHidden('Browse by folder')).toBe(false)
  })
})

describe('custom routes and Next basePath', () => {
  beforeEach(() => {
    Object.assign(routes, { admin: '/cms', api: '/rest' })
    vi.stubEnv('NEXT_BASE_PATH', '/app')
  })

  it('registers the client prefix under routes.api', () => {
    const config = adminNavPlugin()({ routes: { api: '/rest' }, collections: [] } as never) as any

    expect(config.admin.components.beforeNavLinks[0].clientProps.basePath).toBe('/rest/admin-nav')
    expect(config.custom.adminNav.basePath).toBe('/rest/admin-nav')
  })

  it('fetches under the basePath and links under routes.admin', async () => {
    const urls = serve()
    renderWithNative({ basePath: '/rest/admin-nav' })
    await screen.findByText('Pages')

    expect(urls.length).toBeGreaterThan(0)
    expect(urls.filter((url) => !url.startsWith('/app/rest/admin-nav/'))).toEqual([])
    const href = (text: string) => screen.getByText(text).closest('a')!.getAttribute('href')
    // `next/link` adds the basePath itself.
    expect(href('plugin-admin-nav:dashboard')).toBe('/cms')
    expect(href('plugin-admin-nav:customize')).toBe('/cms/nav-customizer')
  })

  it('saves the availability under routes.api', async () => {
    const urls = serve()
    render(React.createElement(NavUserProfile))

    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'plugin-admin-nav:busy' }))

    await waitFor(() => expect(urls).toEqual([`/app/rest/users/${auth.user.id}`]))
  })

  it('starts a new link under routes.admin', async () => {
    serve()
    render(React.createElement(NavCustomizer, { basePath: '/rest/admin-nav' }))
    await screen.findByText('Pages')

    fireEvent.click(screen.getAllByRole('button', { name: /plugin-admin-nav:addItem/ })[0]!)

    expect(await screen.findByDisplayValue('/cms/')).toBeTruthy()
  })
})

describe('an icon name taken from Object.prototype', () => {
  it.each(['constructor', 'toString', '__proto__'])('is unknown (%s)', (name) => {
    expect(getIconPath(name)).toBeUndefined()
  })

  it('does not take the sidebar down', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    serve({ icon: 'constructor' })
    renderWithNative()

    expect(await screen.findByText('Pages')).toBeTruthy()
  })
})
