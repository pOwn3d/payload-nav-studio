import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, handleEndpoints, type Payload, type Plugin } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminNavPlugin } from '../plugin.js'

/**
 * Auto-discovery on a real instance, with labels given as functions and a plugin
 * registered after this one.
 */
const dir = mkdtempSync(path.join(tmpdir(), 'admin-nav-complete-'))

const later: Plugin = (config) => ({
  ...config,
  collections: [...(config.collections ?? []), { slug: 'late-things', fields: [] }],
})

const config = buildConfig({
  secret: randomUUID(),
  db: sqliteAdapter({ client: { url: `file:${path.join(dir, 'db.sqlite')}` } }),
  collections: [
    { slug: 'users', auth: true, fields: [] },
    {
      slug: 'pages',
      labels: {
        singular: 'Page',
        plural: ({ i18n }) => (i18n.language === 'fr' ? 'Mes pages' : 'My pages'),
      },
      fields: [],
    },
    {
      slug: 'broken-labels',
      labels: {
        singular: 'Broken',
        plural: () => {
          throw new Error('label not ready')
        },
      },
      fields: [],
    },
  ],
  globals: [{ slug: 'site', label: () => 'Site settings', fields: [] }],
  plugins: [adminNavPlugin(), later],
  telemetry: false,
  typescript: { autoGenerate: false },
})

let payload: Payload
let token: string

const get = async (url: string) => {
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/admin-nav${url}`, {
      headers: { Authorization: `JWT ${token}` },
    }),
  })
  expect(response.status).toBe(200)
  return response.json()
}

const labels = (groups: Array<{ items: Array<{ id: string; label: unknown }> }>) =>
  Object.fromEntries(groups.flatMap((g) => g.items).map((i) => [i.id, i.label]))

beforeAll(async () => {
  payload = await getPayload({ config })
  const credentials = { email: 'a@example.test', password: randomUUID() }
  await payload.create({ collection: 'users', data: credentials })
  token = (await payload.login({ collection: 'users', data: credentials })).token!
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
  rmSync(dir, { recursive: true, force: true })
})

describe.each([
  ['/default-nav', 'defaultNav'],
  ['/discover', 'groups'],
])('GET %s', (url, key) => {
  it('sends label functions as text, and survives one that throws', async () => {
    const found = labels((await get(url))[key])

    expect(found.pages).toBe('My pages')
    expect(found['global-site']).toBe('Site settings')
    expect(found['broken-labels']).toBe('broken-labels')
  })

  it('includes a collection added by a plugin registered afterwards', async () => {
    expect(labels((await get(url))[key])['late-things']).toBeTruthy()
  })
})

it("shows neither the plugin's own collection nor Payload's internal ones", async () => {
  const ids = Object.keys(labels((await get('/default-nav')).defaultNav))

  expect(ids.sort()).toEqual(['broken-labels', 'global-site', 'late-things', 'pages', 'users'])
})
