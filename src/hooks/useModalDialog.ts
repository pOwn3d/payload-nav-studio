import { useEffect, useRef, useState } from 'react'

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])'

/**
 * Focus and keyboard behaviour of a modal dialog: the focus goes in, Tab stays
 * in, Escape is reported, and the focus returns to the opener on close.
 *
 * Put the returned ref on the dialog element, with `tabIndex={-1}`.
 */
export function useModalDialog(onEscape: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  // Read during the first render: `autoFocus` moves the focus before any effect.
  const [opener] = useState(() =>
    typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null),
  )

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.contains(document.activeElement)) dialog.focus()
    return () => {
      // Still connected: React is only re-running the effect.
      if (!dialog.isConnected) opener?.focus()
    }
  }, [opener])

  // Subscribed once: a key press can re-render the editor while it is being
  // dispatched, and a listener swapped at that moment is never called.
  const escapeRef = useRef(onEscape)
  useEffect(() => {
    escapeRef.current = onEscape
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return escapeRef.current()
      const dialog = ref.current
      if (event.key !== 'Tab' || !dialog) return

      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !(el as HTMLButtonElement).disabled,
      )
      const edge = event.shiftKey ? items[0] : items.at(-1)
      const target = event.shiftKey ? items.at(-1) : items[0]
      const active = document.activeElement
      if (active === edge || active === dialog || !dialog.contains(active)) {
        event.preventDefault()
        target?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  return ref
}
