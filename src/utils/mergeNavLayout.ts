import type { NavGroupConfig, NavItemConfig, NavLayout } from '../types.js'

/**
 * What the default nav looked like when a layout was saved: one key per group,
 * item and sub-item, with its href. Stored inside `navLayout` (a json field),
 * it is what tells an entry the app removed from one the user added.
 */
export type DefaultEntries = Record<string, string>

const groupKey = (id: string) => `g:${id}`
const itemKey = (id: string) => `i:${id}`
const childKey = (itemId: string, id: string) => `c:${itemId}/${id}`

export function listDefaultEntries(groups: NavGroupConfig[]): DefaultEntries {
  const entries: DefaultEntries = {}
  for (const group of groups) {
    entries[groupKey(group.id)] = ''
    for (const item of group.items) {
      entries[itemKey(item.id)] = item.href
      for (const child of item.children ?? []) entries[childKey(item.id, child.id)] = child.href
    }
  }
  return entries
}

/** The admin route 0.19.1 wrote into every link, whatever `routes.admin` was. */
const FORMER_ADMIN_ROUTE = /^\/admin(?=$|[/?#])/

/**
 * A stored layout with its former `/admin` links read under `adminRoute`, so that
 * they work and the visibility rules apply to them. A copy: nothing is written.
 *
 * Without a record of the default (0.19.1) every such link is followed. With
 * one, only those the record holds: any other was typed by the user. A link the
 * default nav itself lists is the app's own and stays.
 */
export function followAdminRoute(
  navLayout: unknown,
  adminRoute: string,
  defaultNav: NavGroupConfig[],
): unknown {
  if (adminRoute === '/admin' || !navLayout || typeof navLayout !== 'object') return navLayout
  const layout = navLayout as Partial<NavLayout>
  if (!Array.isArray(layout.groups)) return navLayout

  const record = layout.defaults && typeof layout.defaults === 'object' ? layout.defaults : null
  const listed = new Set(Object.values(listDefaultEntries(defaultNav)))
  const follow = (href: string): string => {
    if (!FORMER_ADMIN_ROUTE.test(href) || listed.has(href)) return href
    // `routes.admin` may itself sit under `/admin`.
    if (adminRoute && href.startsWith(`${adminRoute}/`)) return href
    const moved = href.replace(FORMER_ADMIN_ROUTE, adminRoute)
    return moved.startsWith('/') ? moved : `/${moved}`
  }
  const move = <T extends { href: string }>(entry: T, key: string): T =>
    typeof entry?.href !== 'string' || (record && record[key] !== entry.href)
      ? entry
      : { ...entry, href: follow(entry.href) }

  const groups = layout.groups.map((group) => {
    if (!Array.isArray(group?.items)) return group
    const items = group.items.map((item) => {
      const moved = move(item, itemKey(item?.id))
      if (!Array.isArray(item?.children)) return moved
      const children = item.children.map((child) => move(child, childKey(item.id, child?.id)))
      return { ...moved, children }
    })
    return { ...group, items }
  })

  const defaults =
    record && Object.fromEntries(Object.entries(record).map(([key, href]) => [key, follow(href)]))

  return { ...layout, groups, ...(defaults && { defaults }) }
}

/**
 * Recorded entries that are gone from the app. Must be computed against the
 * whole default nav: what one user is shown is trimmed to their permissions, so
 * an entry missing from it is not necessarily removed.
 */
export function listRemovedEntries(known: unknown, defaultNav: NavGroupConfig[]): string[] {
  if (!known || typeof known !== 'object') return []
  const current = listDefaultEntries(defaultNav)
  return Object.keys(known).filter((key) => !Object.hasOwn(current, key))
}

/**
 * Bring a stored layout up to date with the default nav, without losing choices.
 *
 * The user's order, labels, icons, visibility, groups and own entries are kept.
 * Entries new in the default are appended. With `known` (the record of the
 * default the layout was saved against) an entry listed in `removed` is dropped
 * and a moved one follows its new href, unless the user had changed it. Without
 * the record — layouts saved before it existed — nothing is dropped.
 *
 * `defaultNav` is what this user is shown; `removed` comes from the server,
 * which sees the whole default (`listRemovedEntries`).
 */
export function mergeNavLayout(
  stored: NavGroupConfig[],
  defaultNav: NavGroupConfig[],
  known: unknown,
  removed: readonly string[] = [],
): NavGroupConfig[] {
  const record = (known && typeof known === 'object' ? known : {}) as Record<string, unknown>
  const current = listDefaultEntries(defaultNav)
  const gone = new Set(removed)
  const present = new Set(Object.keys(listDefaultEntries(stored)))
  const isNew = (key: string) => !present.has(key) && !Object.hasOwn(record, key)

  /** `null` when the entry left the app and the user had not made it theirs. */
  const update = <T extends { href: string }>(entry: T, key: string): T | null => {
    if (!Object.hasOwn(record, key) || record[key] !== entry.href) return entry
    if (gone.has(key)) return null
    return Object.hasOwn(current, key) ? { ...entry, href: current[key]! } : entry
  }

  const defaultItems = new Map(defaultNav.flatMap((g) => g.items).map((i) => [i.id, i]))

  const mergeItem = (item: NavItemConfig): NavItemConfig[] => {
    const children = [
      ...(item.children ?? []).flatMap((child) => update(child, childKey(item.id, child.id)) ?? []),
      ...(defaultItems.get(item.id)?.children ?? []).filter((c) => isNew(childKey(item.id, c.id))),
    ]
    const withChildren = item.children || children.length ? { ...item, children } : item
    const updated = update(withChildren, itemKey(item.id))
    if (updated) return [updated]
    // A removed entry still holding sub-items of the user's own stays.
    return children.length ? [withChildren] : []
  }

  const merged = stored.flatMap((group) => {
    const items = group.items.flatMap(mergeItem)
    const added = (defaultNav.find((g) => g.id === group.id)?.items ?? []).filter((i) =>
      isNew(itemKey(i.id)),
    )
    const next = [...items, ...added]
    const emptied = next.length === 0 && group.items.length > 0
    // Only a group that came from the default goes with it, never one of the user's.
    return emptied && gone.has(groupKey(group.id)) ? [] : [{ ...group, items: next }]
  })

  // New items whose group the stored layout does not have get that group back.
  for (const group of defaultNav) {
    if (merged.some((g) => g.id === group.id)) continue
    const items = group.items.filter((i) => isNew(itemKey(i.id)))
    if (items.length) merged.push({ ...group, items })
  }

  return merged
}
