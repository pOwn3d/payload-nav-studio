#!/usr/bin/env node
/**
 * CI only: point the devDependencies at one end of the declared peer ranges, so the same checks
 * run against the lowest versions the package advertises and against the newest ones.
 *
 *   node scripts/ci-use-versions.mjs floor|latest
 *   pnpm clean --lockfile && pnpm install --no-frozen-lockfile
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

export function devDependenciesFor(manifest, mode) {
  if (mode !== 'floor' && mode !== 'latest') {
    throw new Error(`Expected "floor" or "latest", got "${mode}"`)
  }
  const devDependencies = { ...manifest.devDependencies }
  for (const [name, range] of Object.entries(manifest.peerDependencies)) {
    devDependencies[name] = mode === 'floor' ? semver.minVersion(range).version : range
  }
  // Not a peer, but released in lockstep with payload.
  devDependencies['@payloadcms/db-sqlite'] = devDependencies.payload
  return devDependencies
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  manifest.devDependencies = devDependenciesFor(manifest, process.argv[2])
  writeFileSync('package.json', `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(manifest.devDependencies)
}
