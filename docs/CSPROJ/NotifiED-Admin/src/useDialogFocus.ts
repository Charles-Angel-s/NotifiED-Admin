import { useEffect, useRef } from 'react'

const controls = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]'

export function useDialogFocus(onDismiss: (() => void) | null) {
  const dialog = useRef<HTMLElement>(null)
  const dismiss = useRef(onDismiss)

  useEffect(() => {
    dismiss.current = onDismiss
  }, [onDismiss])

  useEffect(() => {
    const panel = dialog.current
    if (!panel) return
    const returnFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.focus({ preventScroll: true })

    function handleKey(event: KeyboardEvent) {
      if (!panel || event.defaultPrevented || !(event.target instanceof Node) || !panel.contains(event.target)) return
      if (event.key === 'Escape' && dismiss.current) {
        event.preventDefault()
        dismiss.current()
      } else if (event.key === 'Tab') {
        const focusable = Array.from(panel.querySelectorAll<HTMLElement>(controls))
          .filter(element => element.getClientRects().length && element.tabIndex >= 0)
        const current = focusable.indexOf(document.activeElement as HTMLElement)
        const atBoundary = current < 0 || (event.shiftKey ? current === 0 : current === focusable.length - 1)
        if (!atBoundary) return
        event.preventDefault()
        const target = (event.shiftKey ? focusable.at(-1) : focusable[0]) ?? panel
        target.focus()
      }
    }

    // Let React controls inside the dialog handle the key before the dialog does.
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      document.body.style.overflow = previousOverflow
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })
    }
  }, [])

  return dialog
}
