import type { PayloadRequest, SanitizedPermissions } from 'payload'
import { getAccessResults } from 'payload'
import type { NavGroupConfig, NavItemConfig, NavLayout } from '../types.js'
import { adminRouteOf } from '../utils.js'
import { listDefaultEntries } from './mergeNavLayout.js'
import { sanitizeNavGroups } from './navLayoutValidation.js'

/**
 * Permission filtering for the navigation tree.
 *
 * It used to live inside `plugin.ts`, where only the two endpoints declared in
 * that file could reach it. `/badges` — declared elsewhere — therefore answered
 * from the *unfiltered* `defaultNav`, handing back the ids of the very entries
 * `/default-nav` had just removed for that user, plus the business counter
 * behind each of them (badge resolvers run through the Local API, i.e. with
 * `overrideAccess: true`). Sharing the primitive is what makes the three
 * endpoints agree on what a given user is allowed to see.
 */

/**
 * A sanitized permission entry is either `true` (unrestricted) or, when the
 * access function returned a query constraint, `{ permission: true, where }`.
 * When access is denied the key is stripped from the object entirely, so an
 * absent value means "no access" — not "unknown".
 */
export function canRead(perm: unknown): boolean {
  if (perm === true) return true
  return (
    typeof perm === 'object' &&
    perm !== null &&
    (perm as { permission?: unknown }).permission === true
  )
}

/** What one user may be shown, computed once per request. */
export interface NavAccess {
  /** Entries and sub-entries this user may be sent. */
  filter: <T extends { href?: string; children?: unknown }>(entries: T[]) => T[]
  /** Whether an entry survives `filter`, with or without all its sub-entries. */
  isShown: (entry: { href?: string; children?: unknown }) => boolean
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Decide what a user may be shown: collections and globals they cannot read, and
 * those `admin.hidden` hides from them, are left out.
 *
 * Permissions come from `getAccessResults` — `payload.auth` is a plain function
 * and has no `.permissions` property, so the previous acquisition path was a
 * silent no-op that always returned the unfiltered nav.
 *
 * `defaultNav` is given for stored layouts: `admin.group: false` takes an entity
 * out of the navigation, so a saved entry must not bring it back unless the
 * app's own default nav lists it.
 */
export async function createNavAccess(
  req: PayloadRequest,
  defaultNav?: NavGroupConfig[],
): Promise<NavAccess> {
  /**
   * `getAccessResults` is all-or-nothing: it fans out over every collection and
   * global with a single `Promise.all`, and `getEntityPermissions` runs the host's
   * access functions with no try/catch of its own. One host access function that
   * throws — an explicit `throw new Forbidden()`, or the far more common
   * `user.roles.includes('admin')` on a user whose `roles` is undefined — rejects
   * the whole computation for that user.
   *
   * Returning the unfiltered nav there handed the complete map of the panel
   * (every collection and global slug, including the ones `admin.hidden` keeps
   * out of the UI and `autoDiscoverNav` deliberately keeps in, plus every custom
   * admin view path) to whoever tripped it — silently, since the catch was empty.
   * So: fail closed on everything identifiable, keep the custom entries that are
   * not filtered anyway, and say so in the log.
   */
  let permissions: SanitizedPermissions | null = null
  try {
    permissions = await getAccessResults({ req })
  } catch (error) {
    req.payload?.logger?.warn(
      `[admin-nav] Permission computation failed — hiding every collection and global from the nav for this user: ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    )
  }

  const collectionPerms = permissions?.collections ?? {}
  const globalPerms = permissions?.globals ?? {}

  // Only entities actually registered in the config are subject to filtering;
  // hrefs pointing at custom routes are left untouched.
  const collections = new Map((req.payload.config.collections ?? []).map((c) => [c.slug, c]))
  const globals = new Map((req.payload.config.globals ?? []).map((g) => [g.slug, g]))

  /** `admin.hidden`, boolean or per user, as Payload's own navigation reads it. */
  const isHidden = (slug: string, entity: { admin?: { hidden?: unknown } }): boolean => {
    const hidden = entity.admin?.hidden
    if (typeof hidden !== 'function') return hidden === true
    try {
      return Boolean(hidden({ user: req.user }))
    } catch (error) {
      req.payload?.logger?.warn(
        `[admin-nav] admin.hidden threw for "${slug}", hiding it: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      )
      return true
    }
  }

  const adminRoute = escapeRegExp(adminRouteOf(req.payload.config))
  const collectionHref = new RegExp(`${adminRoute}/collections/([^/?#]+)`)
  const globalHref = new RegExp(`${adminRoute}/globals/([^/?#]+)`)

  const listed = defaultNav && Object.values(listDefaultEntries(defaultNav))

  /** `admin.group: false`, and not listed by the app itself. */
  const isOutOfNav = (
    slug: string,
    entity: { admin?: { group?: unknown } },
    pattern: RegExp,
  ): boolean =>
    listed !== undefined &&
    entity.admin?.group === false &&
    !listed.some((href) => href.match(pattern)?.[1] === slug)

  /** Permission predicate for a single nav entry, whatever its depth. */
  const isEntryAllowed = (href: unknown): boolean => {
    if (typeof href !== 'string') return true

    for (const [pattern, entities, perms] of [
      [collectionHref, collections, collectionPerms],
      [globalHref, globals, globalPerms],
    ] as const) {
      const slug = href.match(pattern)?.[1]
      const entity = slug ? entities.get(slug) : undefined
      if (slug && entity) {
        return (
          permissions !== null &&
          canRead(perms[slug]?.read) &&
          !isHidden(slug, entity) &&
          !isOutOfNav(slug, entity, pattern)
        )
      }
    }

    // Custom views and other items: allow by default
    return true
  }

  /**
   * Filter entries and their children. Sub-items may point at collections too
   * (the customizer creates them, and the PATCH validator accepts them), so the
   * predicate has to run at every depth: filtering only the first level left
   * children of unreadable collections visible in the sidebar.
   */
  const filter = <T extends { href?: string; children?: unknown }>(entries: T[]): T[] => {
    const kept: T[] = []

    for (const entry of entries) {
      if (!isEntryAllowed(entry?.href)) continue

      const children = entry?.children
      if (Array.isArray(children) && children.length > 0) {
        const filteredChildren = filter(children as { href?: string; children?: unknown }[])
        // A parent kept only to hold now-hidden children disappears with them.
        if (filteredChildren.length === 0 && !(entry.href || '').trim()) continue
        kept.push({ ...entry, children: filteredChildren } as unknown as T)
      } else {
        kept.push(entry)
      }
    }

    return kept
  }

  return { filter, isShown: (entry) => filter([entry]).length === 1 }
}

/**
 * Filter navigation groups/items based on user permissions.
 * Removes what the user may not see, preventing structure enumeration.
 */
export async function filterNavByPermissions(
  groups: NavGroupConfig[],
  req: PayloadRequest,
): Promise<NavGroupConfig[]> {
  const { filter } = await createNavAccess(req)
  const filtered: NavGroupConfig[] = []

  for (const group of groups) {
    const filteredItems = filter(group.items ?? [])

    // Only include groups that have at least one visible item
    if (filteredItems.length > 0) {
      filtered.push({ ...group, items: filteredItems })
    }
  }

  return filtered
}

/**
 * The part of a stored layout this user may be sent. A copy: the row is left as
 * it is, so what they cannot see today comes back with the right to see it.
 *
 * A group the filtering empties goes, with its record key; a group the user had
 * left empty stays.
 */
export function trimStoredLayout(navLayout: unknown, access: NavAccess): unknown {
  if (!navLayout || typeof navLayout !== 'object') return navLayout
  const layout = navLayout as Partial<NavLayout>
  const dropped = new Set<string>()

  const groups = Array.isArray(layout.groups)
    ? layout.groups.flatMap((group) => {
        if (!Array.isArray(group?.items)) return [group]
        const items = access.filter(group.items)
        if (items.length === 0 && group.items.length > 0) {
          dropped.add(`g:${group.id}`)
          return []
        }
        return [{ ...group, items }]
      })
    : layout.groups

  const defaults =
    layout.defaults && typeof layout.defaults === 'object'
      ? Object.fromEntries(
          Object.entries(layout.defaults).filter(
            ([key, href]) => !dropped.has(key) && access.isShown({ href }),
          ),
        )
      : layout.defaults

  return { ...layout, groups, ...(defaults !== undefined && { defaults }) }
}

/**
 * Put back into a layout being saved what `trimStoredLayout` kept from the user,
 * at its former place: they could not have meant to remove what they never saw.
 */
export function restoreUnseenEntries(
  previous: unknown,
  next: NavLayout,
  access: NavAccess,
): NavLayout {
  const stored = (previous ?? {}) as Partial<NavLayout>
  const previousGroups = sanitizeNavGroups(stored.groups) ?? []
  const groups = next.groups.map((group) => ({ ...group, items: [...(group.items ?? [])] }))
  const present = new Set(groups.flatMap((group) => group.items.map((item) => item.id)))

  const unseenOf = <T extends { id: string; href?: string; children?: unknown }>(entries: T[]) =>
    entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => !access.isShown(entry))

  previousGroups.forEach((group, groupIndex) => {
    const unseen = unseenOf(group.items).filter(({ entry }) => !present.has(entry.id))
    if (unseen.length > 0) {
      let target = groups.find((candidate) => candidate.id === group.id)
      if (!target) {
        target = { ...group, items: [] as NavItemConfig[] }
        groups.splice(groupIndex, 0, target)
      }
      for (const { entry, index } of unseen) target.items.splice(index, 0, entry)
    }

    // Unseen sub-entries of an entry the user was shown.
    for (const item of group.items) {
      const hidden = access.isShown(item) ? unseenOf(item.children ?? []) : []
      if (hidden.length === 0) continue
      for (const target of groups) {
        const position = target.items.findIndex((candidate) => candidate.id === item.id)
        if (position === -1) continue
        const children = [...(target.items[position]!.children ?? [])]
        for (const { entry, index } of hidden) {
          if (!children.some((child) => child.id === entry.id)) children.splice(index, 0, entry)
        }
        target.items[position] = { ...target.items[position]!, children }
      }
    }
  })

  // The record of the default the layout was saved against, for the same entries.
  const seen = trimStoredLayout(stored, access) as Partial<NavLayout>
  const unseenRecord = Object.entries(stored.defaults ?? {}).filter(
    ([key]) => !Object.hasOwn(seen.defaults ?? {}, key),
  )
  const defaults = { ...Object.fromEntries(unseenRecord), ...next.defaults }

  return { ...next, groups, ...(Object.keys(defaults).length > 0 && { defaults }) }
}
