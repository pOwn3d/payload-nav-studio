import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import {
  buildConfig,
  createLocalReq,
  getPayload,
  handleEndpoints,
  type Payload,
} from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolveLayout } from '../hooks/useNavPreferences.js'
import { adminNavPlugin } from '../plugin.js'
import type { NavGroupConfig } from '../types.js'
import { followAdminRoute } from '../utils/mergeNavLayout.js'
import { createNavAccess } from '../utils/navPermissions.js'

/**
 * A menu saved by 0.19.1, which wrote `/admin/…` whatever `routes.admin` was and
 * kept no record of the default, read by an app whose admin sits at `/cms`.
 */
const dir = mkdtempSync(path.join(tmpdir(), 'admin-nav-legacy-'))
const isBoss = (user: unknown) => (user as { role?: string } | null)?.role === 'boss'

const config = buildConfig({
  secret: randomUUID(),
  db: sqliteAdapter({ client: { url: `file:${path.join(dir, 'db.sqlite')}` } }),
  routes: { admin: '/cms' },
  collections: [
    { slug: 'users', auth: true, fields: [{ name: 'role', type: 'text' }] },
    { slug: 'pages', fields: [] },
    { slug: 'invoices', access: { read: ({ req }) => isBoss(req.user) }, fields: [] },
    { slug: 'secrets', admin: { hidden: ({ user }) => !isBoss(user) }, fields: [] },
    { slug: 'internals', admin: { group: false }, fields: [] },
  ],
  plugins: [adminNavPlugin()],
  telemetry: false,
  typescript: { autoGenerate: false },
})

const entry = (id: string, href: string) => ({ id, href, label: id, icon: 'box' })

/** As 0.19.1 stored it: `{ groups, version }`. */
const legacy = {
  version: 1,
  groups: [
    {
      id: 'collections',
      title: 'Mine',
      items: [
        entry('invoices', '/admin/collections/invoices'),
        {
          ...entry('pages', '/admin/collections/pages'),
          children: [entry('unpaid', '/admin/collections/invoices?unpaid=1')],
        },
        entry('secrets', '/admin/collections/secrets'),
        entry('internals', '/admin/collections/internals'),
        entry('own', '/help'),
      ],
    },
  ],
}

let payload: Payload
let userId: number | string
let token: string

const call = async (method: string, url: string, body?: unknown) => {
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/admin-nav${url}`, {
      method,
      headers: {
        Authorization: `JWT ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  })
  expect(response.status).toBe(200)
  return response.json()
}

const become = (role: 'boss' | 'staff') =>
  payload.update({ collection: 'users', id: userId, data: { role } as never })

const prefsCollection = 'admin-nav-preferences' as never

const storedRow = async () =>
  (await payload.find({ collection: prefsCollection, depth: 0 })).docs[0] as unknown as {
    id: number
    navLayout: { groups: NavGroupConfig[]; defaults?: Record<string, string> }
  }

const store = async (navLayout: unknown) => {
  await payload.delete({ collection: prefsCollection, where: { id: { exists: true } } })
  await payload.create({
    collection: prefsCollection,
    data: { user: userId, navLayout, version: 1 } as never,
  })
}

/** Every href of a nav, at any depth. */
const hrefs = (groups: Array<{ items?: any[] }>): string[] => {
  const walk = (entries: any[]): string[] =>
    entries.flatMap((e) => [e.href, ...walk(e.children ?? [])])
  return groups.flatMap((g) => walk(g.items ?? []))
}

/** What the sidebar displays. */
const sidebar = async () => {
  const { defaultNav, navVersion } = await call('GET', '/default-nav')
  const prefs = await call('GET', '/preferences')
  return resolveLayout({
    storedVersion: prefs.version,
    currentVersion: navVersion,
    storedGroups: prefs.navLayout.groups,
    storedDefaults: prefs.navLayout.defaults,
    removed: prefs.removed,
    defaultNav,
  }).layout
}

beforeAll(async () => {
  payload = await getPayload({ config })
  const credentials = { email: 'a@example.test', password: randomUUID() }
  const user = await payload.create({
    collection: 'users',
    data: { ...credentials, role: 'staff' } as never,
  })
  userId = user.id
  token = (await payload.login({ collection: 'users', data: credentials })).token!
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
  rmSync(dir, { recursive: true, force: true })
})

describe('a menu saved by 0.19.1 under routes.admin = "/cms"', () => {
  beforeAll(async () => {
    await become('staff')
    await store(legacy)
  })

  it('is read with working links and without what is forbidden or hidden', async () => {
    const before = await storedRow()

    const { navLayout } = await call('GET', '/preferences')

    expect(hrefs(navLayout.groups)).toEqual(['/cms/collections/pages', '/help'])
    expect(await storedRow()).toEqual(before)
  })

  it('shows each entry once, with no link left under /admin', async () => {
    const shown = hrefs(await sidebar())

    const hidden = (href: string) => href.startsWith('/admin') || /invoices|secrets|internals/.test(href)
    expect(shown.filter(hidden)).toEqual([])
    expect(shown).toContain('/cms/collections/pages')
    expect(shown.filter((href) => href === '/cms/collections/pages')).toHaveLength(1)
  })

  it('is saved without duplicates, keeping what the user was not shown', async () => {
    await call('PATCH', '/preferences', {
      navLayout: { version: 2, groups: await sidebar(), defaults: {} },
    })

    const stored = hrefs((await storedRow()).navLayout.groups)
    expect(new Set(stored).size).toBe(stored.length)
    expect(stored.filter((href) => href.startsWith('/admin'))).toEqual([])
    expect(stored).toEqual(
      expect.arrayContaining([
        '/cms/collections/invoices',
        '/cms/collections/invoices?unpaid=1',
        '/cms/collections/secrets',
        '/cms/collections/internals',
      ]),
    )

    await become('boss')
    const back = hrefs(await sidebar())
    expect(back).toEqual(
      expect.arrayContaining(['/cms/collections/invoices', '/cms/collections/secrets']),
    )
    // `admin.group: false` takes it out of the navigation for everybody.
    expect(back.filter((href) => href.includes('internals'))).toEqual([])
  })
})

describe('a layout saved before routes.admin moved', () => {
  it('follows it for the default entries and filters them', async () => {
    await become('staff')
    await store({
      ...legacy,
      defaults: {
        'i:invoices': '/admin/collections/invoices',
        'i:pages': '/admin/collections/pages',
      },
    })

    const { navLayout } = await call('GET', '/preferences')

    // `secrets` is not in the record: a link the user typed is left as typed.
    expect(hrefs(navLayout.groups)).toEqual([
      '/cms/collections/pages',
      '/admin/collections/invoices?unpaid=1',
      '/admin/collections/secrets',
      '/admin/collections/internals',
      '/help',
    ])
  })
})

describe('links the app lists itself', () => {
  const layout = (href: string) => ({ groups: [{ id: 'g', title: 'G', items: [entry('a', href)] }] })
  const followed = (href: string, adminRoute: string, defaultNav: NavGroupConfig[] = []) =>
    hrefs((followAdminRoute(layout(href), adminRoute, defaultNav) as typeof legacy).groups)

  it('stay as they are, and so does a link already under the admin route', () => {
    expect(followed('/admin/tools', '/cms', layout('/admin/tools').groups)).toEqual(['/admin/tools'])
    expect(followed('/admin/cms/account', '/admin/cms')).toEqual(['/admin/cms/account'])
    expect(followed('/administration', '/cms')).toEqual(['/administration'])
    expect(followed('/admin/account', '')).toEqual(['/account'])
    expect(followed('/admin?tab=1', '')).toEqual(['/?tab=1'])
  })

  it('keep an `admin.group: false` entity the default nav names', async () => {
    // Signed in: the default access refuses a visitor everything.
    const user = await payload.findByID({ collection: 'users', id: userId })
    const req = await createLocalReq({ user: { ...user, collection: 'users' } as never }, payload)
    const internal = entry('internals', '/cms/collections/internals')

    expect((await createNavAccess(req, [])).isShown(internal)).toBe(false)
    const listed = [{ id: 'g', title: 'G', items: [internal] }]
    expect((await createNavAccess(req, listed)).isShown(internal)).toBe(true)
  })
})
