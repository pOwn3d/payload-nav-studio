import { describe, expect, it } from 'vitest'
import type { NavGroupConfig, NavItemConfig } from '../types.js'
import { listDefaultEntries, mergeNavLayout } from '../utils/mergeNavLayout.js'

const item = (id: string, over: Partial<NavItemConfig> = {}): NavItemConfig => ({
  id,
  href: `/admin/collections/${id}`,
  label: id,
  icon: 'file-text',
  ...over,
})
const group = (id: string, items: NavItemConfig[]): NavGroupConfig => ({ id, title: id, items })
const ids = (groups: NavGroupConfig[]) => groups.map((g) => [g.id, g.items.map((i) => i.id)])

describe('mergeNavLayout', () => {
  it('does not duplicate an entry the user moved to another group', () => {
    const nav = [group('a', [item('pages')]), group('b', [item('posts')])]
    const stored = [group('mine', [item('posts'), item('pages')])]

    expect(ids(mergeNavLayout(stored, nav, undefined))).toEqual([['mine', ['posts', 'pages']]])
  })

  it('keeps a removed entry the user had pointed elsewhere', () => {
    const before = [group('a', [item('pages'), item('posts')])]
    const stored = [group('a', [item('pages', { href: '/admin/mine' }), item('posts')])]
    const after = [group('a', [item('posts')])]

    expect(ids(mergeNavLayout(stored, after, listDefaultEntries(before)))).toEqual([
      ['a', ['pages', 'posts']],
    ])
  })

  it('keeps a removed entry that holds a sub-item of the user', () => {
    const before = [group('a', [item('pages')])]
    const own = item('drafts', { href: '/admin/drafts' })
    const stored = [group('a', [item('pages', { children: [own] })])]

    const merged = mergeNavLayout(stored, [], listDefaultEntries(before))

    expect(merged[0]!.items[0]!.children).toEqual([own])
  })

  it('keeps an empty group the user created', () => {
    expect(ids(mergeNavLayout([group('mine', [])], [], {}))).toEqual([['mine', []]])
  })
})
