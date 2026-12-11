import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, handleEndpoints, type Config, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminNavPlugin } from '../plugin.js'

/**
 * A real Payload instance on a throw-away SQLite file, with an admin collection
 * that is not `users`. Both accounts get id 1, which is the point.
 */
const dir = mkdtempSync(path.join(tmpdir(), 'admin-nav-rest-'))

const config = buildConfig({
  secret: randomUUID(),
  db: sqliteAdapter({ client: { url: `file:${path.join(dir, 'db.sqlite')}` } }),
  admin: { user: 'admins' },
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'admins', auth: true, fields: [] },
  ],
  plugins: [adminNavPlugin()],
  telemetry: false,
  typescript: { autoGenerate: false },
})

let payload: Payload
const tokens: Record<'users' | 'admins', string> = { users: '', admins: '' }
let rowId: number | string

const call = async (as: 'users' | 'admins', method: string, url: string, body?: unknown) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api${url}`, {
      method,
      headers: {
        Authorization: `JWT ${tokens[as]}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  })

beforeAll(async () => {
  payload = await getPayload({ config })
  for (const collection of ['users', 'admins'] as const) {
    const credentials = { email: `${collection}@example.test`, password: randomUUID() }
    await payload.create({ collection: collection as never, data: credentials as never })
    const session = await payload.login({ collection: collection as never, data: credentials })
    tokens[collection] = session.token!
  }

  const saved = await call('admins', 'PATCH', '/admin-nav/preferences', {
    collapsedGroups: ['content'],
  })
  expect(saved.status).toBe(200)
  const rows = await payload.find({ collection: 'admin-nav-preferences' as never })
  rowId = rows.docs[0]!.id
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
  rmSync(dir, { recursive: true, force: true })
})

describe('preferences REST route when admin.user is not "users"', () => {
  it('refuses another auth collection that shares the numeric id', async () => {
    expect((await call('users', 'GET', '/admin-nav-preferences')).status).toBe(403)
    expect((await call('users', 'GET', `/admin-nav-preferences/${rowId}`)).status).toBe(403)
    expect(
      (await call('users', 'PATCH', `/admin-nav-preferences/${rowId}`, { collapsedGroups: [] }))
        .status,
    ).toBe(403)
    expect((await call('users', 'DELETE', `/admin-nav-preferences/${rowId}`)).status).toBe(403)
    expect((await call('users', 'POST', '/admin-nav-preferences', {})).status).toBe(403)
  })

  it('reports which recorded default entries no longer exist', async () => {
    await call('admins', 'PATCH', '/admin-nav/preferences', {
      navLayout: {
        groups: [],
        version: 1,
        defaults: { 'i:users': '/admin/collections/users', 'i:ghost': '/admin/ghost' },
      },
    })

    const read = await call('admins', 'GET', '/admin-nav/preferences')

    expect(((await read.json()) as { removed: string[] }).removed).toEqual(['i:ghost'])
  })

  it('serves the administrator who owns the row', async () => {
    expect((await call('admins', 'GET', `/admin-nav-preferences/${rowId}`)).status).toBe(200)
    expect(
      (await call('admins', 'PATCH', `/admin-nav-preferences/${rowId}`, { collapsedGroups: ['x'] }))
        .status,
    ).toBe(200)
    expect((await call('admins', 'DELETE', `/admin-nav-preferences/${rowId}`)).status).toBe(200)
  })
})

describe('owner collection resolved by the plugin', () => {
  const ownerOf = (incoming: Partial<Config>, options?: { userCollectionSlug?: string }) => {
    const out = adminNavPlugin(options)(incoming as Config) as Config
    const preferences = out.collections!.find((c) => c.slug === 'admin-nav-preferences')!
    return (preferences.fields as Array<{ name?: string; relationTo?: unknown }>).find(
      (f) => f.name === 'user',
    )!.relationTo
  }
  const auth = (slug: string) => ({ slug, auth: true, fields: [] })

  it('follows admin.user', () => {
    expect(ownerOf({ admin: { user: 'admins' }, collections: [auth('users'), auth('admins')] })).toBe(
      'admins',
    )
  })

  it('follows Payload when admin.user is left out: first auth collection, else "users"', () => {
    expect(ownerOf({ collections: [{ slug: 'pages', fields: [] }, auth('staff')] })).toBe('staff')
    expect(ownerOf({ collections: [] })).toBe('users')
  })
})

describe('explicit userCollectionSlug that disagrees with admin.user', () => {
  it('does not open the rows to that other collection', () => {
    const out = adminNavPlugin({ userCollectionSlug: 'users' })({
      admin: { user: 'admins' },
      collections: [],
    } as unknown as Config) as Config
    const access = out.collections![0]!.access as Record<string, (args: unknown) => unknown>
    const req = (collection: string) => ({
      user: { id: 1, collection },
      payload: { config: { admin: { user: 'admins' } } },
    })

    for (const operation of ['read', 'create', 'update', 'delete']) {
      expect(access[operation]!({ req: req('users') })).toBe(false)
    }
    // The relation targets `users`: an admin id stored there would name a
    // different account, so the REST route stays closed to everyone.
    expect(access.read!({ req: req('admins') })).toBe(false)
  })

  // A row holds an admin id: deleting the account of the same id in another
  // collection must not remove it.
  it('leaves the rows alone when an account of that other collection is deleted', () => {
    const run = (collections: Config['collections']) =>
      adminNavPlugin({ userCollectionSlug: 'users' })({
        admin: { user: 'admins' },
        collections,
      } as unknown as Config) as Config

    const declared = run([{ slug: 'users', auth: true, fields: [] }])
    expect(declared.collections!.find((c) => c.slug === 'users')!.hooks?.beforeDelete).toBeUndefined()
    expect(run([]).onInit).toBeUndefined()
  })
})
