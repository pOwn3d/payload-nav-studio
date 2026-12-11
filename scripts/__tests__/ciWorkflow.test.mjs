import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { describe, expect, it } from 'vitest'
import { devDependenciesFor } from '../ci-use-versions.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const workflow = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')

/** The lines of one job: from its key to the next key at the same depth. */
const job = (name) => workflow.match(new RegExp(`^  ${name}:\\n((?:(?:    .*)?\\n)*)`, 'm'))?.[1] ?? ''

describe('devDependenciesFor', () => {
  const sample = {
    peerDependencies: { payload: '^3.1.2', next: '>=16.4.5 <17.0.0', react: '~19.0.9 || ^19.3.1' },
    devDependencies: { payload: '^3.5.0', '@payloadcms/db-sqlite': '^3.5.0', vitest: '^4.0.0' },
  }

  it('pins the lowest version of every peer range, the database adapter with payload', () => {
    expect(devDependenciesFor(sample, 'floor')).toEqual({
      payload: '3.1.2',
      '@payloadcms/db-sqlite': '3.1.2',
      next: '16.4.5',
      react: '19.0.9',
      vitest: '^4.0.0',
    })
  })

  it('opens every peer to its whole range for the newest release', () => {
    expect(devDependenciesFor(sample, 'latest')).toMatchObject({
      ...sample.peerDependencies,
      '@payloadcms/db-sqlite': '^3.1.2',
    })
  })

  it('refuses an unknown mode instead of testing the locked versions twice', () => {
    expect(() => devDependenciesFor(sample, 'lastest')).toThrow(/floor|latest/)
  })
})

describe('CI workflow', () => {
  it('tests the floor, on the oldest Node declared, and the latest release', () => {
    const floor = semver.minVersion(manifest.engines.node).version

    expect(job('build')).toContain(`{ deps: floor, node-version: '${floor}' }`)
    expect(job('build')).toMatch(/\{ deps: latest, node-version: '\d+' \}/)
    expect(job('build')).toContain('node scripts/ci-use-versions.mjs')
  })

  it('publishes only after the build and the audit, from a protected environment', () => {
    expect(job('audit')).toContain('pnpm audit --audit-level high')
    expect(job('publish')).toContain('needs: [build, audit]')
    expect(job('publish')).toContain('environment: npm-publish')
    expect(job('publish')).not.toContain('contents: write')
  })

  it('keeps the CI helper out of the published package', () => {
    expect(manifest.files).toContain('!scripts/ci-use-versions.mjs')
  })
})
