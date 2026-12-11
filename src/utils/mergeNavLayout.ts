import type { NavGroupConfig, NavItemConfig } from '../types.js'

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

/**
 * Bring a stored layout up to date with the default nav, without losing choices.
 *
 * The user's order, labels, icons, visibility, groups and own entries are kept.
 * Entries new in the default are appended. With `known` (the record of the
 * default the layout was saved against) an entry that left the default is
 * dropped and a moved one follows its new href, unless the user had changed it.
 * Without it — layouts saved before the record existed — nothing is dropped.
 */
export function mergeNavLayout(
  stored: NavGroupConfig[],
  defaultNav: NavGroupConfig[],
  known: unknown,
): NavGroupConfig[] {
  const record = (known && typeof known === 'object' ? known : {}) as Record<string, unknown>
  const current = listDefaultEntries(defaultNav)
  const present = new Set(Object.keys(listDefaultEntries(stored)))
  const isNew = (key: string) => !present.has(key) && !Object.hasOwn(record, key)

  /** `null` when the entry left the default and the user had not made it theirs. */
  const update = <T extends { href: string }>(entry: T, key: string): T | null => {
    if (!Object.hasOwn(record, key) || record[key] !== entry.href) return entry
    return Object.hasOwn(current, key) ? { ...entry, href: current[key]! } : null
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
    return emptied && !Object.hasOwn(current, groupKey(group.id)) ? [] : [{ ...group, items: next }]
  })

  // New items whose group the stored layout does not have get that group back.
  for (const group of defaultNav) {
    if (merged.some((g) => g.id === group.id)) continue
    const items = group.items.filter((i) => isNew(itemKey(i.id)))
    if (items.length) merged.push({ ...group, items })
  }

  return merged
}
