// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GroupEditor } from '../components/GroupEditor.js'
import { NavCustomizer } from '../components/NavCustomizer.js'
import type { NavGroupConfig, NavItemConfig } from '../types.js'

const auth = { user: { id: 1, collection: 'users' } }
const translation = {
  t: (key: string) => key,
  i18n: { language: 'en', fallbackLanguage: 'en' },
  languageOptions: [{ label: 'English', value: 'en' }],
}
vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' } } }),
  useAuth: () => auth,
  useTranslation: () => translation,
}))

// The props handed to dnd-kit: jsdom has no layout to drag across.
const dnd = vi.hoisted(() => ({ props: null as any }))
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>()
  const { createElement } = await import('react')
  return {
    ...actual,
    DndContext: (props: any) => {
      dnd.props = props
      return createElement(actual.DndContext, props)
    },
  }
})

const k = (name: string) => `plugin-admin-nav:${name}`

const item = (id: string, label: string): NavItemConfig => ({
  id,
  href: `/admin/collections/${id}`,
  label,
  icon: 'box',
})
const layout = (): NavGroupConfig[] => [
  { id: 'content', title: 'Content', items: [item('pages', 'Pages'), item('posts', 'Posts')] },
  { id: 'empty', title: 'Empty', items: [] },
]

function serve(groups = layout(), discovered: NavGroupConfig[] = []) {
  const saved: NavGroupConfig[][] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        saved.push(JSON.parse(init.body as string).navLayout.groups)
        return Response.json({})
      }
      if (url.endsWith('/default-nav')) return Response.json({ defaultNav: groups, navVersion: 1 })
      if (url.endsWith('/discover')) return Response.json({ groups: discovered })
      return Response.json({ navLayout: { groups, version: 1 }, version: 1, collapsedGroups: [] })
    }),
  )
  return saved
}

async function open(groups?: NavGroupConfig[], discovered?: NavGroupConfig[]) {
  const saved = serve(groups, discovered)
  render(React.createElement(NavCustomizer))
  await screen.findByText('Content')
  return saved
}

async function save(saved: NavGroupConfig[][]) {
  fireEvent.click(screen.getAllByRole('button', { name: k('save') })[0]!)
  await waitFor(() => expect(saved.length).toBeGreaterThan(0))
  return saved.at(-1)!
}

const button = (name: string) => screen.getByRole('button', { name })
const group = (title: string) =>
  screen.getByText(title).closest<HTMLElement>('.admin-nav-sortable-group')!
/** `false` when something called `preventDefault`, so the key did not reach the control. */
const press = (el: Element, key: string, extra: object = {}) =>
  fireEvent.keyDown(el, { key, code: key === ' ' ? 'Space' : key, ...extra })

beforeEach(() => {
  auth.user = { ...auth.user, id: auth.user.id + 1 }
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('the buttons of a row', () => {
  const buttons = [
    `${k('hide')}: Content`,
    `${k('edit')}: Content`,
    `${k('delete')}: Content`,
    `${k('hide')}: Pages`,
    `${k('edit')}: Pages`,
    `${k('delete')}: Pages`,
  ]

  it.each(buttons)('keeps Enter and Space for itself (%s)', async (name) => {
    await open()

    expect(press(button(name), 'Enter')).toBe(true)
    expect(press(button(name), ' ')).toBe(true)
  })

  it.each(['Content', 'Pages'])('leaves the keyboard drag to the handle (%s)', async (label) => {
    await open()
    const handle = button(`${k('move')}: ${label}`)

    expect(handle.getAttribute('aria-roledescription')).toBe('sortable')
    await act(async () => void expect(press(handle, 'Enter')).toBe(false))
  })
})

describe('Ctrl+Z', () => {
  const hidden = () => screen.queryByRole('button', { name: `${k('show')}: Pages` }) !== null

  it.each(['ctrlKey', 'metaKey'])('stays in a text field (%s)', async (modifier) => {
    await open()
    fireEvent.click(button(`${k('hide')}: Pages`))

    expect(press(screen.getByLabelText(k('searchItems')), 'z', { [modifier]: true })).toBe(true)
    expect(hidden()).toBe(true)

    expect(press(document.body, 'z', { [modifier]: true })).toBe(false)
    expect(hidden()).toBe(false)
  })

  it('does not undo the menu behind an open dialog', async () => {
    await open()
    fireEvent.click(button(`${k('hide')}: Pages`))
    fireEvent.click(button(`${k('edit')}: Posts`))

    press(within(screen.getByRole('dialog')).getByRole('button', { name: k('cancel') }), 'z', {
      ctrlKey: true,
    })

    expect(hidden()).toBe(true)
  })
})

describe('Escape in the entry dialog', () => {
  const dialog = () => screen.queryByRole('dialog')
  const openEntry = async () => {
    await open()
    fireEvent.click(button(`${k('edit')}: Pages`))
    fireEvent.change(screen.getByDisplayValue('Pages'), { target: { value: 'Typed' } })
  }

  it('closes the icon search first, then the dialog', async () => {
    await openEntry()
    const iconButton = button(`${k('iconField')}: box`)
    fireEvent.click(iconButton)

    press(screen.getByLabelText(k('searchIcon')), 'Escape')

    expect(screen.queryByLabelText(k('searchIcon'))).toBeNull()
    expect(screen.getByDisplayValue('Typed')).toBeTruthy()
    expect(document.activeElement).toBe(iconButton)

    press(iconButton, 'Escape')
    expect(dialog()).toBeNull()
  })

  it('closes the sub-entry form first', async () => {
    await openEntry()
    fireEvent.click(button(k('addSubmenu')))

    press(screen.getByPlaceholderText(k('childLabelPlaceholder')), 'Escape')

    expect(screen.queryByPlaceholderText(k('childLabelPlaceholder'))).toBeNull()
    expect(screen.getByDisplayValue('Typed')).toBeTruthy()
  })
})

describe('Escape when the key press re-renders the editor first', () => {
  // Seen in a Next app: React's own listener on `document` runs first and
  // re-renders the editor while the event is still being dispatched there.
  it('still closes the dialog', () => {
    const onCancel = vi.fn()
    let rerender = () => {}
    const earlier = () => act(() => rerender())
    document.addEventListener('keydown', earlier)
    const element = () =>
      React.createElement(GroupEditor, { onSave: () => {}, onCancel: () => onCancel() })
    const view = render(element())
    rerender = () => view.rerender(element())

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    document.removeEventListener('keydown', earlier)

    expect(onCancel).toHaveBeenCalledOnce()
  })
})

describe('dialogs', () => {
  const focusables = () =>
    [...screen.getByRole('dialog').querySelectorAll<HTMLElement>('button, input')].filter(
      (el) => !(el as HTMLButtonElement).disabled,
    )

  it.each([
    ['entry', `${k('edit')}: Pages`],
    ['group', `${k('edit')}: Content`],
    ['new group', k('addGroup')],
  ])('keeps the focus inside and gives it back (%s)', async (_name, opener) => {
    await open()
    const trigger = button(opener)
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.contains(document.activeElement)).toBe(true)

    const first = focusables()[0]!
    const last = focusables().at(-1)!
    last.focus()
    press(last, 'Tab')
    expect(document.activeElement).toBe(first)
    press(first, 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(last)

    // Focus lost to the page (a field that closed): Tab brings it back.
    ;(document.activeElement as HTMLElement).blur()
    press(document.body, 'Tab')
    expect(document.activeElement).toBe(first)

    press(first, 'Escape')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('announces the outcome of an action', async () => {
    const saved = await open()
    await save(saved)

    // dnd-kit has a live region of its own: this one is the toast.
    const toast = document.querySelector('.admin-nav-toast')!
    expect(toast.getAttribute('role')).toBe('status')
    await waitFor(() => expect(toast.textContent).toBe(k('savedSuccess')))
  })
})

describe('an empty group', () => {
  const rect = (top: number) => ({
    top,
    bottom: top + 40,
    left: 0,
    right: 100,
    width: 100,
    height: 40,
  })

  it('is a drop target for an entry', async () => {
    await open()
    const ids = ['group-content', 'item-content-pages', 'item-content-posts', 'group-empty']
    const tops = [60, 40, 80, 400]

    const [hit] = dnd.props.collisionDetection({
      active: { id: 'item-content-pages' },
      collisionRect: rect(390),
      droppableContainers: ids.map((id) => ({ id })),
      droppableRects: new Map(ids.map((id, i) => [id, rect(tops[i]!)])),
      pointerCoordinates: null,
    })
    expect(hit.id).toBe('group-empty')

    act(() =>
      dnd.props.onDragEnd({
        active: {
          id: 'item-content-pages',
          data: { current: { groupId: 'content', item: item('pages', 'Pages') } },
        },
        over: { id: hit.id, data: { current: undefined } },
      }),
    )

    expect(within(group('Empty')).getByText('Pages')).toBeTruthy()
    expect(within(group('Content')).queryByText('Pages')).toBeNull()
  })

  it('does not take over drops inside a group that has entries', async () => {
    await open()
    const ids = ['group-content', 'item-content-pages']

    // Dragged right onto the centre of its own group.
    const [hit] = dnd.props.collisionDetection({
      active: { id: 'item-content-posts' },
      collisionRect: rect(60),
      droppableContainers: ids.map((id) => ({ id })),
      droppableRects: new Map([
        ['group-content', rect(60)],
        ['item-content-pages', rect(40)],
      ]),
      pointerCoordinates: null,
    })

    expect(hit.id).toBe('item-content-pages')

    // Even if its own group were reported, the entry must not be lost.
    act(() =>
      dnd.props.onDragEnd({
        active: {
          id: 'item-content-posts',
          data: { current: { groupId: 'content', item: item('posts', 'Posts') } },
        },
        over: { id: 'group-content', data: { current: undefined } },
      }),
    )
    expect(within(group('Content')).getByText('Posts')).toBeTruthy()
  })
})

describe('identifiers', () => {
  it('stay unique when a new group takes an existing name', async () => {
    const saved = await open()

    fireEvent.click(button(k('addGroup')))
    fireEvent.change(screen.getByLabelText(k('titleField')), { target: { value: 'Content' } })
    fireEvent.click(button(k('create')))
    const groups = await save(saved)

    expect(groups.map((g) => g.id)).toEqual(['content', 'empty', 'content-2'])
    expect(groups[0]!.items).toHaveLength(2)
  })

  it('stay unique when "Discover" finds the route a changed entry came from', async () => {
    const moved = layout()
    moved[0]!.items[0]!.href = '/admin/elsewhere'
    const saved = await open(moved, [
      { id: 'content', title: 'Content', items: [item('pages', 'Pages again')] },
    ])

    fireEvent.click(button(k('discover')))
    await screen.findByText('Pages again')
    const groups = await save(saved)

    expect(groups[0]!.items.map((i) => i.id)).toEqual(['pages', 'posts', 'pages-2'])
  })
})

describe('group titles of the sidebar', () => {
  const read = (file: string) => readFileSync(file, 'utf-8')
  const css = read(path.join(__dirname, '../styles/admin-nav.css'))
  const colors = read(
    path.join(__dirname, '../../node_modules/@payloadcms/ui/dist/scss/colors.scss'),
  )

  const rgb = (value: string): number[] => {
    const hex = value.match(/^#([0-9a-f]{6})$/i)
    if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16))
    return value.match(/\d+/g)!.map(Number)
  }
  const luminance = (value: string) => {
    const [r, g, b] = rgb(value).map((c) => {
      const s = c / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (high! + 0.05) / (low! + 0.05)
  }

  /** A Payload theme variable, followed to its colour, in one theme. */
  const themeColor = (name: string, dark: boolean): string => {
    const darkBlock = colors.indexOf("html[data-theme='dark']")
    const scope = dark ? colors.slice(darkBlock) : colors.slice(0, darkBlock)
    const base = scope.match(new RegExp(`${name}: var\\((--color-base-\\d+)\\)`))![1]!
    return colors.match(new RegExp(`${base}: (rgb\\([^)]*\\))`))![1]!
  }

  it.each([
    ['light', false],
    ['dark', true],
  ])('read at 4.5:1 or more in the %s theme', (_theme, dark) => {
    const declarations = [...css.matchAll(/--nav-section-label: var\((--[\w-]+), (#[0-9a-f]+)\)/gi)]
    const panels = [...css.matchAll(/--nav-panel: var\((--[\w-]+), (#[0-9a-f]+)\)/gi)]
    const [, label, labelFallback] = declarations[dark ? 1 : 0]!
    const [, panel, panelFallback] = panels[dark ? 1 : 0]!

    expect(contrast(themeColor(label!, dark), themeColor(panel!, dark))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(labelFallback!, panelFallback!)).toBeGreaterThanOrEqual(4.5)
  })
})
