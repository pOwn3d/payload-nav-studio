import type { LocalizedString, NavGroupConfig, NavItemConfig } from './types.js'

/**
 * Check if a label is a multi-language record.
 */
export function isMultiLang(
  label: string | Record<string, string>,
): label is Record<string, string> {
  return typeof label === 'object' && label !== null
}

/**
 * Resolve a potentially multi-language label to a string.
 * Falls back to: lang → fallback → first available value → empty string.
 */
export function resolveLabel(
  label: string | Record<string, string>,
  lang: string,
  fallback?: string,
): string {
  if (typeof label === 'string') return label
  return label[lang] ?? (fallback ? label[fallback] : undefined) ?? Object.values(label)[0] ?? ''
}

/**
 * Languages an editor offers for a label: the admin's (`languageOptions`), the
 * current one, and any the label already carries.
 */
export function labelLanguages(
  options: ReadonlyArray<{ value: string }> | undefined,
  current: string,
  label: LocalizedString,
): string[] {
  const codes = (options ?? []).map((option) => option.value)
  return [...new Set([...codes, current, ...(isMultiLang(label) ? Object.keys(label) : [])])]
}

/** Trim a label; a per-language record loses its empty entries, `''` when none is left. */
export function trimLabel(label: LocalizedString): LocalizedString {
  if (!isMultiLang(label)) return label.trim()
  const kept = Object.entries(label)
    .map(([lang, value]) => [lang, value.trim()] as const)
    .filter(([, value]) => value)
  return kept.length > 0 ? Object.fromEntries(kept) : ''
}

/**
 * Compute a numeric fingerprint from a nav structure.
 * Used to detect when the defaultNav config has changed so that
 * stored layouts can be merged with it.
 *
 * The fingerprint is a simple djb2 hash of the serialized group/item IDs and hrefs.
 * It is intentionally NOT a cryptographic hash — just a fast structural signature.
 */
export function computeNavFingerprint(groups: NavGroupConfig[]): number {
  // Build a lightweight structural key from group IDs and item IDs/hrefs
  const parts: string[] = []
  for (const group of groups) {
    parts.push(`g:${group.id}`)
    for (const item of group.items) {
      parts.push(`i:${item.id}:${item.href}`)
      if (item.children) {
        for (const child of item.children) {
          parts.push(`c:${child.id}:${child.href}`)
        }
      }
    }
  }
  const str = parts.join('|')

  // djb2 hash
  let hash = 5381
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0
  }
  // Return positive integer
  return hash >>> 0
}

/**
 * Deduplicate nav items by `id` across groups.
 *
 * If the same item id appears in multiple groups (typically a config bug),
 * keep the first occurrence and drop subsequent ones. Logs a `console.warn`
 * for each duplicate so the consumer can fix the source config.
 *
 * Returns a new array; never mutates the input.
 */
export function dedupeNavItems(groups: NavGroupConfig[]): NavGroupConfig[] {
  const seen = new Set<string>()
  const result: NavGroupConfig[] = []

  for (const group of groups) {
    const items: NavItemConfig[] = []
    for (const item of group.items ?? []) {
      if (seen.has(item.id)) {
        // eslint-disable-next-line no-console
        console.warn(
          `[admin-nav] Duplicate item id "${item.id}" detected in group "${group.id}" — keeping the first occurrence only.`,
        )
        continue
      }
      seen.add(item.id)
      items.push(item)
    }
    result.push({ ...group, items })
  }

  return result
}

/** `routes.admin` without its trailing slash: `''` when the admin sits at the root. */
export function adminRouteOf(config: { routes?: { admin?: string } }): string {
  const route = config.routes?.admin ?? '/admin'
  // A loop, not a regular expression: `/\/+$/` backtracks on long runs of slashes.
  let end = route.length
  while (end > 0 && route[end - 1] === '/') end--
  return route.slice(0, end)
}

/** Link protocols that must never appear in a nav href. */
const FORBIDDEN_HREF_PROTOCOLS = ['javascript:', 'data:', 'vbscript:']

/**
 * Whether a nav href is safe to store and render.
 *
 * Only same-origin absolute paths are accepted. An empty href is allowed: it
 * marks a non-navigating entry (a parent that only opens its children).
 *
 * Rejects protocol-relative URLs (`//evil.com`, and the `/\evil.com` variant
 * browsers normalise the same way), which are off-site navigations that the
 * "must start with /" rule alone lets through.
 */
export function isSafeHref(href: string): boolean {
  // Strip raw TAB, LF and CR anywhere in the string, not just at the ends: the
  // WHATWG URL parser removes them before resolving, so `/<TAB>/evil.com` is
  // navigated to as `https://evil.com/`. Trimming alone leaves the internal
  // ones in place, and the protocol-relative check below would then inspect a
  // different string than the browser acts on.
  const value = href.replace(/[\t\n\r]/g, '').trim().toLowerCase()
  if (value === '') return true
  if (FORBIDDEN_HREF_PROTOCOLS.some((protocol) => value.startsWith(protocol))) return false
  if (value.startsWith('//') || value.startsWith('/\\')) return false
  return value.startsWith('/')
}
