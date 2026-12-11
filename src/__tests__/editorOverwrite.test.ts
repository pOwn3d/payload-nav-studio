// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupEditor } from '../components/GroupEditor.js'
import { NavCustomizer } from '../components/NavCustomizer.js'
import { NavItemEditor } from '../components/NavItemEditor.js'
import type { NavItemConfig } from '../types.js'

const auth = { user: { id: 1, collection: 'users' }, setUser: vi.fn() }
const translation = {
  t: (key: string) => key,
  i18n: { language: 'fr', fallbackLanguage: 'en' },
  languageOptions: [
    { label: 'Français', value: 'fr' },
    { label: 'English', value: 'en' },
  ],
}

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' } } }),
  useAuth: () => auth,
  useTranslation: () => translation,
}))

const SAVE = 'plugin-admin-nav:save'

const item = (label: NavItemConfig['label'], over: Partial<NavItemConfig> = {}): NavItemConfig => ({
  id: 'pages',
  href: '/admin/collections/pages',
  label,
  icon: 'file-text',
  ...over,
})
const nav = (label: string) => [{ id: 'content', title: 'Content', items: [item(label)] }]

/** Stand-in server; `status` is what the preferences read answers. */
function serve(server: { label: string; status?: number }) {
  const saved: any[] = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      saved.push(JSON.parse(init.body as string))
      return Response.json({ success: true })
    }
    if (url.endsWith('/default-nav')) {
      return Response.json({ defaultNav: nav('Pages'), navVersion: 1000 })
    }
    if (server.status) return Response.json({ error: 'nope' }, { status: server.status })
    return Response.json({
      navLayout: { groups: nav(server.label), version: 1000 },
      version: 1000,
      collapsedGroups: [],
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return saved
}

const saveButton = () => screen.getByRole('button', { name: SAVE }) as HTMLButtonElement

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('customizer when the load fails', () => {
  it.each([500, 429])('disables Save and says why (%i)', async (status) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const saved = serve({ label: 'Mine', status })
    render(React.createElement(NavCustomizer))

    expect((await screen.findByRole('alert')).textContent).toBe('plugin-admin-nav:loadError')
    expect(saveButton().disabled).toBe(true)
    fireEvent.click(saveButton())
    expect(saved).toEqual([])
  })
})

describe('customizer when the server cannot be reached', () => {
  it('disables Save and says why', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    render(React.createElement(NavCustomizer))

    expect((await screen.findByRole('alert')).textContent).toBe('plugin-admin-nav:loadError')
    expect(saveButton().disabled).toBe(true)
  })
})

describe('customizer when the tab cache is older than the server', () => {
  it('edits and saves what the server holds', async () => {
    serve({ label: 'Old label' })
    const first = render(React.createElement(NavCustomizer))
    await screen.findByText('Old label')
    first.unmount()

    // Saved from another device within the cache lifetime.
    const saved = serve({ label: 'New label' })
    render(React.createElement(NavCustomizer))

    await screen.findByText('New label')
    expect(screen.queryByText('Old label')).toBeNull()
    fireEvent.click(saveButton())
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0].navLayout.groups[0].items[0].label).toBe('New label')
  })
})

describe('customizer when the permissions hide the whole default nav', () => {
  it('still shows and saves the stored layout', async () => {
    const saved: any[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          saved.push(JSON.parse(init.body as string))
          return Response.json({ success: true })
        }
        // What the server answers when an access function of the app throws.
        if (url.endsWith('/default-nav')) return Response.json({ defaultNav: [], navVersion: 2 })
        return Response.json({
          navLayout: {
            groups: nav('My orders'),
            version: 1,
            defaults: { 'g:content': '', 'i:pages': '/admin/collections/pages' },
          },
          version: 1,
          collapsedGroups: [],
          removed: [],
        })
      }),
    )
    render(React.createElement(NavCustomizer))

    await screen.findByText('My orders')
    fireEvent.click(saveButton())
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0].navLayout.groups[0].items[0].label).toBe('My orders')
    expect(saved[0].navLayout.defaults).toHaveProperty(['i:pages'])
  })
})

describe('multi-language labels', () => {
  const record = { fr: 'Brouillons', en: 'Drafts' }
  const parent = item(
    { fr: 'Pages', en: 'Pages' },
    { children: [item(record, { id: 'drafts', href: '/admin/drafts', icon: '#888888' })] },
  )

  const editSubItem = () => {
    const onSave = vi.fn()
    render(React.createElement(NavItemEditor, { item: parent, onSave, onCancel: vi.fn() }))
    fireEvent.click(screen.getByRole('button', { name: 'plugin-admin-nav:edit' }))
    return onSave
  }
  const confirm = () => {
    fireEvent.click(screen.getByRole('button', { name: 'plugin-admin-nav:ok' }))
    fireEvent.click(saveButton())
  }
  const value = (name: string) => (screen.getByRole('textbox', { name }) as HTMLInputElement).value

  it('keeps a sub-item record confirmed without a change', () => {
    const onSave = editSubItem()
    confirm()

    expect(onSave.mock.calls[0]![0].children[0].label).toEqual(record)
  })

  it('offers both languages of a sub-item and keeps the one left alone', () => {
    const onSave = editSubItem()
    const label = 'plugin-admin-nav:labelField'
    // The parent has its own pair of inputs: the sub-item's come after.
    const inputs = (lang: string) =>
      screen.getAllByRole('textbox', { name: `${label} (${lang})` }) as HTMLInputElement[]
    expect([inputs('fr')[1]!.value, inputs('en')[1]!.value]).toEqual(['Brouillons', 'Drafts'])

    fireEvent.change(inputs('fr')[1]!, { target: { value: 'À relire' } })
    confirm()

    expect(onSave.mock.calls[0]![0].children[0].label).toEqual({ fr: 'À relire', en: 'Drafts' })
  })

  it.each([
    [
      'item',
      'plugin-admin-nav:labelField',
      () =>
        React.createElement(NavItemEditor, {
          item: item({ fr: 'Pages' }),
          onSave: vi.fn(),
          onCancel: vi.fn(),
        }),
    ],
    [
      'group',
      'plugin-admin-nav:titleField',
      () =>
        React.createElement(GroupEditor, {
          group: { id: 'g', title: { fr: 'Contenu' }, items: [] },
          onSave: vi.fn(),
          onCancel: vi.fn(),
        }),
    ],
  ])('offers every admin language in the %s editor', (_kind, field, element) => {
    render(element())

    // `en` is neither the current language nor in the record.
    expect(value(`${field} (fr)`)).not.toBe('')
    expect(value(`${field} (en)`)).toBe('')
  })
})
