import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminNavPlugin } from '../plugin.js'
import type { NavGroupConfig } from '../types.js'

/**
 * A real Payload instance with the admin moved to `/cms`, where one account loses
 * the right to read a collection and gets other entities hidden from it.
 */
const dir = mkdtempSync(path.join(tmpdir(), 'admin-nav-permissions-'))
const isBoss = (user: unknown) => (user as { role?: string } | null)?.role === 'boss'

const entry = (id: string, href: string, extra: Record<string, unknown> = {}) => ({
  id,
  href,
  label: id,
  icon: 'box',
  ...extra,
})

const defaultNav: NavGroupConfig[] = [
  {
    id: 'money',
    title: 'Money',
    groupBadge: async () => 7,
    items: [entry('invoices', '/cms/collections/invoices')],
  },
  {
    id: 'content',
    title: 'Content',
    items: [
      entry('pages', '/cms/collections/pages', {
        children: [
          entry('drafts', '/cms/collections/pages?draft=1'),
          entry('unpaid', '/cms/collections/invoices?unpaid=1', { childBadge: async () => 42 }),
        ],
      }),
      entry('audits', '/cms/collections/audits'),
      entry('ledger', '/cms/globals/ledger'),
    ],
  },
]

const config = buildConfig({
  secret: randomUUID(),
  db: sqliteAdapter({ client: { url: `file:${path.join(dir, 'db.sqlite')}` } }),
  routes: { admin: '/cms' },
  collections: [
    { slug: 'users', auth: true, fields: [{ name: 'role', type: 'text' }] },
    { slug: 'pages', fields: [] },
    { slug: 'invoices', access: { read: ({ req }) => isBoss(req.user) }, fields: [] },
    { slug: 'audits', admin: { hidden: ({ user }) => !isBoss(user) }, fields: [] },
    { slug: 'internals', admin: { group: false }, fields: [] },
  ],
  globals: [{ slug: 'ledger', admin: { hidden: ({ user }) => !isBoss(user) }, fields: [] }],
  plugins: [adminNavPlugin({ defaultNav })],
  telemetry: false,
  typescript: { autoGenerate: false },
})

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

const storedRow = async () =>
  (await payload.find({ collection: 'admin-nav-preferences' as never, depth: 0 }))
    .docs[0] as unknown as { navLayout: { groups: NavGroupConfig[]; defaults: object } }

/** Every href of a nav, at any depth. */
const hrefs = (groups: Array<{ items?: any[] }>): string[] => {
  const walk = (entries: any[]): string[] =>
    entries.flatMap((e) => [e.href, ...walk(e.children ?? [])])
  return groups.flatMap((g) => walk(g.items ?? []))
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

describe('with routes.admin = "/cms"', () => {
  it('sends neither the entries nor the counters of what the user cannot read', async () => {
    await become('staff')

    const { defaultNav: nav } = await call('GET', '/default-nav')
    expect(hrefs(nav)).toEqual(['/cms/collections/pages', '/cms/collections/pages?draft=1'])
    expect(await call('GET', '/badges')).toEqual({ groups: {}, children: {} })
  })

  it('sends them to somebody who may read them', async () => {
    await become('boss')

    const { defaultNav: nav } = await call('GET', '/default-nav')
    expect(hrefs(nav)).toEqual(hrefs(defaultNav))
    expect(await call('GET', '/badges')).toEqual({
      groups: { money: 7 },
      children: { unpaid: 42 },
    })
  })

  it('leaves entities hidden from this user, or from the nav, out of discovery', async () => {
    await become('staff')
    const staff = hrefs((await call('GET', '/discover')).groups)
    expect(staff).toContain('/cms/collections/pages')
    expect(staff.filter((href) => /audits|ledger|internals|invoices/.test(href))).toEqual([])

    await become('boss')
    const boss = hrefs((await call('GET', '/discover')).groups)
    expect(boss).toContain('/cms/collections/audits')
    expect(boss).toContain('/cms/globals/ledger')
    // `admin.group: false` takes it out of the navigation for everybody.
    expect(boss.filter((href) => href.includes('internals'))).toEqual([])
  })
})

describe('a saved layout after a right is lost', () => {
  const layout = {
    version: 1,
    groups: [
      defaultNav[1]!,
      { id: 'money', title: 'My money', items: defaultNav[0]!.items },
      { id: 'later', title: 'Later', items: [] },
    ],
    defaults: {
      'g:money': '',
      'i:invoices': '/cms/collections/invoices',
      'g:content': '',
      'i:pages': '/cms/collections/pages',
      'c:pages/unpaid': '/cms/collections/invoices?unpaid=1',
    },
  }

  beforeAll(async () => {
    await become('boss')
    await call('PATCH', '/preferences', { navLayout: layout })
    await become('staff')
  })

  it('is served without what the user can no longer read, and the row stays', async () => {
    const before = await storedRow()

    const prefs = await call('GET', '/preferences')

    expect(hrefs(prefs.navLayout.groups)).toEqual([
      '/cms/collections/pages',
      '/cms/collections/pages?draft=1',
    ])
    expect(prefs.navLayout.groups.map((g: { id: string }) => g.id)).toEqual(['content', 'later'])
    expect(JSON.stringify(prefs)).not.toMatch(/invoices|audits|ledger|My money/)
    expect(await storedRow()).toEqual(before)
  })

  it('keeps the unseen entries in place when the user saves what they were shown', async () => {
    const shown = (await call('GET', '/preferences')).navLayout
    shown.groups[0].items[0].label = 'Renamed'

    await call('PATCH', '/preferences', { navLayout: shown })

    const { navLayout } = await storedRow()
    expect(navLayout.groups.map((g) => g.id)).toEqual(['content', 'money', 'later'])
    expect(hrefs(navLayout.groups)).toEqual(hrefs(layout.groups))
    expect(navLayout.groups[0]!.items[0]!.label).toBe('Renamed')
    expect(navLayout.groups[1]!.title).toBe('My money')
    expect(navLayout.defaults).toEqual(layout.defaults)

    await become('boss')
    const back = (await call('GET', '/preferences')).navLayout
    expect(hrefs(back.groups)).toEqual(hrefs(layout.groups))
  })
})
