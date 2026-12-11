import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { describe, expect, it } from 'vitest'

/**
 * What the package declares has to be installable: every version a range here accepts must be one
 * the installed Payload accepts too. CI runs this against the floor and against the latest release.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(join(root, 'package.json'))
const read = (path) => readFileSync(join(root, path), 'utf8')
const manifest = JSON.parse(read('package.json'))
const peers = manifest.peerDependencies

// Not `require(`${name}/package.json`)`: the Payload packages do not export it.
const installed = (name) => JSON.parse(read(join('node_modules', name, 'package.json')))

const payloadPackages = ['payload', '@payloadcms/next', '@payloadcms/translations', '@payloadcms/ui']

describe('declared versions', () => {
  it('only advertises Node versions that Payload runs on', () => {
    expect(semver.subset(manifest.engines.node, installed('payload').engines.node)).toBe(true)
  })

  it('only advertises Next versions that Payload accepts', () => {
    expect(semver.subset(peers.next, installed('@payloadcms/next').peerDependencies.next)).toBe(true)
  })

  it.each(['react', 'react-dom'])('only advertises %s versions that Payload accepts', (name) => {
    expect(semver.subset(peers[name], installed('@payloadcms/ui').peerDependencies[name])).toBe(true)
  })

  it('keeps one floor for every Payload package, none older than 3.94.2', () => {
    const ranges = new Set(payloadPackages.map((name) => peers[name]))

    expect(ranges.size).toBe(1)
    expect(semver.gte(semver.minVersion(peers.payload), '3.94.2')).toBe(true)
  })

  it('is tested on versions it declares', () => {
    for (const name of Object.keys(peers)) {
      const version = installed(name).version
      expect(semver.satisfies(version, peers[name]), `${name}@${version}`).toBe(true)
    }
  })

  it('states the same ranges in the README', () => {
    const readme = read('README.md')
    const escape = (range) => range.replaceAll('|', '\\|')

    for (const [name, range] of Object.entries(peers)) {
      expect(readme).toContain(`| \`${name}\` | \`${escape(range)}\` |`)
    }
    expect(readme).toContain(`| **Node.js** | \`${escape(manifest.engines.node)}\` |`)
    expect(readme).toContain(`| **Next.js** | \`${escape(peers.next)}\` |`)
    expect(readme).toContain(`| **Payload CMS** | \`${escape(peers.payload)}\` |`)
  })
})
