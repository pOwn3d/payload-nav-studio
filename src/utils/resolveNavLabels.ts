import type { PayloadRequest } from 'payload'
import type { NavGroupConfig, NavItemConfig } from '../types.js'

/**
 * Payload accepts a function as a collection or global label, and auto-discovery
 * carries it over. JSON drops functions, so call them for this request.
 */
export function resolveNavLabels(groups: NavGroupConfig[], req: PayloadRequest): NavGroupConfig[] {
  const resolve = (entry: NavItemConfig): NavItemConfig => {
    const label: unknown = entry.label
    const children = entry.children && { children: entry.children.map(resolve) }
    if (typeof label !== 'function') return { ...entry, ...children }
    try {
      return { ...entry, ...children, label: String(label({ i18n: req.i18n, t: req.t })) }
    } catch (error) {
      req.payload.logger.warn(
        `[admin-nav] The label function of "${entry.id}" threw: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      )
      return { ...entry, ...children, label: entry.id }
    }
  }

  return groups.map((group) => ({ ...group, items: group.items.map(resolve) }))
}
