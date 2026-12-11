// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useNavPreferences } from '../hooks/useNavPreferences.js'
import type { NavGroupConfig, NavItemConfig } from '../types.js'
import { listRemovedEntries } from '../utils/mergeNavLayout.js'

/**
 * The hook against a stand-in server that keeps what it is sent, so a "deploy"
 * is just a different default nav served on the next load.
 */

const item = (id: string, over: Partial<NavItemConfig> = {}): NavItemConfig => ({
  id,
  href: `/admin/collections/${id}`,
  label: id,
  icon: 'file-text',
  ...over,
})
const group = (id: string, items: NavItemConfig[]): NavGroupConfig => ({ id, title: id, items })

interface Server {
  defaultNav: NavGroupConfig[]
  /** What `/default-nav` shows this user; the whole default when unset. */
  visible?: NavGroupConfig[]
  navVersion: number
  row: { navLayout: any; version: number | null; collapsedGroups: string[] }
  deletes: number
}

function serve(server: Server) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        server.deletes++
        server.row = { navLayout: null, version: null, collapsedGroups: [] }
        return Response.json({ success: true })
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(init.body as string)
        if (body.navLayout) {
          server.row.navLayout = body.navLayout
          server.row.version = body.navLayout.version
        }
        return Response.json({ success: true })
      }
      if (url.endsWith('/default-nav')) {
        return Response.json({
          defaultNav: server.visible ?? server.defaultNav,
          navVersion: server.navVersion,
        })
      }
      return Response.json({
        ...server.row,
        removed: listRemovedEntries(server.row.navLayout?.defaults, server.defaultNav),
      })
    }),
  )
}

async function load() {
  const hook = renderHook(() => useNavPreferences())
  await waitFor(() => expect(hook.result.current.isLoaded).toBe(true))
  return hook
}

const shape = (groups: NavGroupConfig[]) =>
  groups.map((g) => [g.id, g.items.map((i) => i.id)] as const)

const stored = (groups: NavGroupConfig[], version = 1000): Server['row'] => ({
  navLayout: { groups, version },
  version,
  collapsedGroups: [],
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('a stored layout when the default nav changes', () => {
  it('keeps order and renames, shows the new entry and deletes nothing', async () => {
    const server: Server = {
      defaultNav: [group('content', [item('pages'), item('posts'), item('media')])],
      navVersion: 2000,
      row: stored([group('content', [item('posts', { label: 'My articles' }), item('pages')])]),
      deletes: 0,
    }
    serve(server)

    const { result } = await load()

    expect(shape(result.current.layout)).toEqual([['content', ['posts', 'pages', 'media']]])
    expect(result.current.layout[0]!.items[0]!.label).toBe('My articles')
    expect(result.current.isCustom).toBe(true)
    expect(server.deletes).toBe(0)
  })

  it('after a save, drops what left the default and keeps what the user chose', async () => {
    const server: Server = {
      defaultNav: [
        group('content', [item('pages'), item('posts'), item('media')]),
        group('shop', [item('orders')]),
      ],
      navVersion: 1000,
      row: { navLayout: null, version: null, collapsedGroups: [] },
      deletes: 0,
    }
    serve(server)
    const first = await load()
    const mine = item('docs', { href: '/admin/docs', label: 'Docs' })
    await act(async () => {
      // `media` is removed by the user, `docs` is added by them.
      await first.result.current.save([
        group('content', [item('posts'), item('pages'), mine]),
        group('shop', [item('orders')]),
      ])
    })
    first.unmount()

    // Deploy: `orders` (and its group) is gone, `pages` moved, `forms` is new.
    server.defaultNav = [
      group('content', [
        item('pages', { href: '/admin/collections/pages-v2' }),
        item('posts'),
        item('media'),
        item('forms'),
      ]),
    ]
    server.navVersion = 2000
    const { result } = await load()

    expect(shape(result.current.layout)).toEqual([['content', ['posts', 'pages', 'docs', 'forms']]])
    expect(result.current.layout[0]!.items[1]!.href).toBe('/admin/collections/pages-v2')
    expect(server.deletes).toBe(0)
  })

  it('adds a new group at the end and a new sub-item under its parent', async () => {
    const child = (id: string) => ({ ...item(id), href: `/admin/collections/tickets?s=${id}` })
    const server: Server = {
      defaultNav: [
        group('support', [item('tickets', { children: [child('open'), child('closed')] })]),
        group('shop', [item('orders')]),
      ],
      navVersion: 2000,
      row: stored([
        group('support', [item('tickets', { label: 'Mine', children: [child('open')] })]),
      ]),
      deletes: 0,
    }
    serve(server)

    const { result } = await load()

    expect(shape(result.current.layout)).toEqual([
      ['support', ['tickets']],
      ['shop', ['orders']],
    ])
    expect(result.current.layout[0]!.items[0]!.children!.map((c) => c.id)).toEqual([
      'open',
      'closed',
    ])
    expect(result.current.layout[0]!.items[0]!.label).toBe('Mine')
  })
})

describe('entries hidden from the user by permissions', () => {
  const mine = item('orders', { label: 'My orders' })
  const full = [group('shop', [item('pages'), item('orders')])]

  it('survive a deploy and the next save, and can still be removed later', async () => {
    const server: Server = {
      defaultNav: full,
      navVersion: 1000,
      row: { navLayout: null, version: null, collapsedGroups: [] },
      deletes: 0,
    }
    serve(server)
    const first = await load()
    await act(async () => {
      await first.result.current.save([group('shop', [mine, item('pages')])])
    })
    first.unmount()

    // The read right on `orders` is lost, then a deploy adds `forms`.
    server.defaultNav = [group('shop', [item('pages'), item('orders'), item('forms')])]
    server.visible = [group('shop', [item('pages'), item('forms')])]
    server.navVersion = 2000
    const second = await load()
    expect(second.result.current.layout[0]!.items.map((i) => i.label)).toEqual([
      'My orders',
      'pages',
      'forms',
    ])
    await act(async () => {
      await second.result.current.save(second.result.current.layout)
    })
    second.unmount()

    // Now `orders` really leaves the app.
    server.defaultNav = [group('shop', [item('pages'), item('forms')])]
    server.visible = undefined
    server.navVersion = 3000
    const { result } = await load()
    expect(shape(result.current.layout)).toEqual([['shop', ['pages', 'forms']]])
  })
})

describe('a removed entry the user adds back themselves', () => {
  it('is theirs from then on', async () => {
    const server: Server = {
      defaultNav: [group('shop', [item('pages'), item('orders')])],
      navVersion: 1000,
      row: { navLayout: null, version: null, collapsedGroups: [] },
      deletes: 0,
    }
    serve(server)
    const first = await load()
    await act(async () => {
      await first.result.current.save([group('shop', [item('orders'), item('pages')])])
    })
    first.unmount()

    server.defaultNav = [group('shop', [item('pages')])]
    server.navVersion = 2000
    const second = await load()
    await act(async () => {
      await second.result.current.save([group('shop', [item('pages'), item('orders')])])
    })
    second.unmount()

    server.navVersion = 3000
    const { result } = await load()
    expect(shape(result.current.layout)).toEqual([['shop', ['pages', 'orders']]])
  })
})

describe('collapsed groups without a stored layout', () => {
  it('survive a reload: the row version means nothing without a layout', async () => {
    // What the collection stores for a row created by a collapse alone.
    const server: Server = {
      defaultNav: [group('content', [item('pages')])],
      navVersion: 2000,
      row: { navLayout: null, version: 1, collapsedGroups: ['content'] },
      deletes: 0,
    }
    serve(server)

    const { result } = await load()

    expect(result.current.collapsedGroups).toEqual(['content'])
    expect(result.current.isCustom).toBe(false)
    expect(server.deletes).toBe(0)
  })
})
