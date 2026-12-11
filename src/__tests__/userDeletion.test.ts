import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, handleEndpoints, type Config, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminNavPlugin } from '../plugin.js'

/**
 * Deleting an account that has saved preferences, on a real SQLite database with
 * its constraints: the owner column is `NOT NULL` and `ON DELETE SET NULL`.
 */
const dir = mkdtempSync(path.join(tmpdir(), 'admin-nav-delete-'))

const configFor = (name: string, collections: Config['collections'], extra: Partial<Config> = {}) =>
  buildConfig({
    ...extra,
    secret: randomUUID(),
    db: sqliteAdapter({ client: { url: `file:${path.join(dir, `${name}.sqlite`)}` } }),
    collections,
    plugins: [adminNavPlugin()],
    telemetry: false,
    typescript: { autoGenerate: false },
  })

const hostCalls: Array<number | string> = []
const declared = configFor('declared', [
  {
    slug: 'users',
    auth: true,
    fields: [],
    // A hook of the host's own, which must keep running.
    hooks: { beforeDelete: [({ id }) => void hostCalls.push(id)] },
  },
])
/** No auth collection at all: Payload adds its own `users` after the plugins. */
let hostStarted = 0
const builtIn = configFor('built-in', [{ slug: 'pages', fields: [] }], {
  onInit: () => void (hostStarted += 1),
})

const instances: Payload[] = []
const start = async (config: typeof declared, key: string) => {
  const payload = await getPayload({ config, key })
  instances.push(payload)
  return payload
}

const account = async (payload: Payload) => {
  const credentials = { email: `${randomUUID()}@example.test`, password: randomUUID() }
  const user = await payload.create({ collection: 'users', data: credentials })
  await payload.create({
    collection: 'admin-nav-preferences' as never,
    data: { user: user.id, collapsedGroups: ['content'] } as never,
  })
  return { ...credentials, id: user.id }
}

const rowsOf = async (payload: Payload) =>
  (await payload.find({ collection: 'admin-nav-preferences' as never, depth: 0 })).docs.map(
    (doc) => (doc as unknown as { user: number }).user,
  )

let payload: Payload
let admin: Awaited<ReturnType<typeof account>>

beforeAll(async () => {
  // `handleEndpoints` uses the default instance.
  payload = await start(declared, 'default')
  admin = await account(payload)
}, 60_000)

afterAll(async () => {
  await Promise.all(instances.map((instance) => instance.destroy()))
  rmSync(dir, { recursive: true, force: true })
})

describe('deleting a user who has preferences', () => {
  it('answers 200 over REST, removes their row only and keeps the host hook', async () => {
    const victim = await account(payload)
    const { token } = await payload.login({ collection: 'users', data: admin })

    const response = await handleEndpoints({
      config: declared,
      request: new Request(`http://localhost:3000/api/users/${victim.id}`, {
        method: 'DELETE',
        headers: { Authorization: `JWT ${token}` },
      }),
    })

    expect(response.status).toBe(200)
    expect(await rowsOf(payload)).toEqual([admin.id])
    expect(hostCalls).toEqual([victim.id])
  })

  it('works for a bulk delete', async () => {
    const first = await account(payload)
    const second = await account(payload)

    const { errors } = await payload.delete({
      collection: 'users',
      where: { id: { in: [first.id, second.id] } },
    })

    expect(errors).toEqual([])
    expect(await rowsOf(payload)).toEqual([admin.id])
  })

  it("works on the `users` collection Payload adds itself", async () => {
    const other = await start(builtIn, 'built-in')
    const victim = await account(other)

    await other.delete({ collection: 'users', id: victim.id })

    expect(await rowsOf(other)).toEqual([])
    // The plugin goes through `onInit` here: the host's own must still run.
    expect(hostStarted).toBe(1)
  }, 60_000)
})
