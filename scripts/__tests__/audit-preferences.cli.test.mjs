import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * The command as a user gets it: packed, installed with npm into a throw-away
 * Payload app on a throw-away SQLite file, and started from `node_modules/.bin`.
 */
const root = fileURLToPath(new URL('../../', import.meta.url))
const work = mkdtempSync(path.join(tmpdir(), 'admin-nav-audit-'))
const app = path.join(work, 'app')
const database = path.join(app, 'db.sqlite')

const link = (name) => {
  const target = path.join(app, 'node_modules', name)
  mkdirSync(path.dirname(target), { recursive: true })
  symlinkSync(path.join(root, 'node_modules', name), target, 'dir')
}

/**
 * The app's config. `extra` adds what an app can do to its database on boot: a
 * column it does not have yet, a production migration and an `onInit` seed.
 */
const configSource = (extra = false) => `
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig } from 'payload'
import { createAdminNavPreferencesCollection } from ${JSON.stringify(
  pathToFileURL(path.join(root, 'src/collections/AdminNavPreferences.ts')).href,
)}

export default buildConfig({
  secret: 'throw-away',
  db: sqliteAdapter({
    client: { url: ${JSON.stringify(`file:${database}`)} },
    ${
      extra
        ? `prodMigrations: [{ name: 'on-boot', down: async () => {}, up: async ({ payload }) => {
      await payload.create({ collection: 'orders', data: { reference: 'migrated' } })
    } }],`
        : ''
    }
  }),
  ${
    extra
      ? `onInit: async (payload) => {
    await payload.create({ collection: 'orders', data: { reference: 'seeded' } })
  },`
      : ''
  }
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'orders', fields: [
      { name: 'user', type: 'relationship', relationTo: 'users' },
      { name: 'reference', type: 'text' },
      ${extra ? "{ name: 'notYetMigrated', type: 'text' }," : ''}
    ] },
    createAdminNavPreferencesCollection(),
  ],
  telemetry: false,
  typescript: { autoGenerate: false },
})
`

const query = (sql) => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(database)
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}
const schema = () => query('SELECT name, sql FROM sqlite_master ORDER BY name')

const cli = (args = [], extraEnv = {}) => {
  const env = { ...process.env, PAYLOAD_CONFIG_PATH: 'payload.config.ts' }
  delete env.NODE_ENV
  Object.assign(env, extraEnv)
  const result = spawnSync('npx', ['--no', '--', 'admin-nav-audit-preferences', ...args], {
    cwd: app,
    env,
    encoding: 'utf-8',
    timeout: 90_000,
  })
  return { code: result.status, out: `${result.stdout}${result.stderr}` }
}

beforeAll(async () => {
  // A package directory holding what `files` publishes and the command reads.
  // `dist/` is transpiled here because the test suite runs before the build.
  const pkg = path.join(work, 'pkg')
  mkdirSync(path.join(pkg, 'scripts'), { recursive: true })
  mkdirSync(path.join(pkg, 'dist/utils'), { recursive: true })
  copyFileSync(path.join(root, 'package.json'), path.join(pkg, 'package.json'))
  copyFileSync(
    path.join(root, 'scripts/audit-preferences.mjs'),
    path.join(pkg, 'scripts/audit-preferences.mjs'),
  )
  for (const module of ['utils', 'utils/navLayoutValidation']) {
    const source = readFileSync(path.join(root, `src/${module}.ts`), 'utf-8')
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    })
    writeFileSync(path.join(pkg, `dist/${module}.js`), outputText)
  }
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', work], {
    cwd: pkg,
    stdio: 'ignore',
  })
  const { name, version } = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf-8'))
  const tarball = path.join(work, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`)

  mkdirSync(app, { recursive: true })
  writeFileSync(path.join(app, 'package.json'), '{ "private": true, "type": "module" }\n')
  execFileSync(
    'npm',
    ['install', tarball, '--legacy-peer-deps', '--offline', '--no-audit', '--no-fund'],
    { cwd: app, stdio: 'ignore' },
  )
  // The peers, from this repository — after npm, which would prune them.
  link('payload')
  link('@payloadcms/db-sqlite')
  writeFileSync(path.join(app, 'payload.config.ts'), configSource())

  // Schema and rows, pushed by an app that does not have the extra column yet.
  const { getPayload } = await import('payload')
  const { default: config } = await import(pathToFileURL(path.join(app, 'payload.config.ts')).href)
  const payload = await getPayload({ config, key: randomUUID() })
  await payload.create({ collection: 'orders', data: { reference: 'kept' } })
  await payload.destroy()

  writeFileSync(path.join(app, 'payload.config.ts'), configSource(true))
}, 120_000)

afterAll(() => rmSync(work, { recursive: true, force: true }))

describe('admin-nav-audit-preferences, installed from a tarball with npm', () => {
  it('prints its help through npx', () => {
    const { code, out } = cli(['--help'])
    expect(out).toContain('--collection=<slug>')
    expect(code).toBe(0)
  }, 100_000)

  it('leaves the database schema untouched in report mode', () => {
    const before = schema()
    const { code, out } = cli()
    expect(out).toContain('0 row(s) read')
    expect(code).toBe(0)
    expect(schema()).toEqual(before)
  }, 100_000)

  it.each([
    ['in production', { NODE_ENV: 'production' }],
    ['with PAYLOAD_DROP_DATABASE set', { PAYLOAD_DROP_DATABASE: 'true' }],
  ])('writes nothing %s', (_, env) => {
    const before = schema()
    const { code, out } = cli([], env)
    expect(out).toContain('0 row(s) read')
    expect(code).toBe(0)
    expect(schema()).toEqual(before)
    expect(query('SELECT reference FROM orders')).toEqual([{ reference: 'kept' }])
  }, 100_000)

  it('refuses a business collection, and deletes nothing in it', () => {
    const { code, out } = cli(['--collection=orders', '--fix'])
    expect(out).toContain('not an admin-nav preferences collection')
    expect(query('SELECT reference FROM orders')).toEqual([{ reference: 'kept' }])
    expect(code).toBe(1)
  }, 100_000)

  it('exits non-zero for a collection that does not exist', () => {
    const { code, out } = cli(['--collection=nope'])
    expect(out).toContain('No collection `nope`')
    expect(code).toBe(1)
  }, 100_000)
})
