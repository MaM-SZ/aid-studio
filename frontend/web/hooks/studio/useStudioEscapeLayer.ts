'use client'

import { createContext, useLayoutEffect, useRef } from 'react'

type EscapeLayer = {
  dismiss: () => void
  enabled: () => boolean
}

export const StudioOverlayActiveContext = createContext(true)

const layers = new WeakMap<Window, EscapeLayer[]>()

/**
 * Canvas portals and inline editors share one Escape order. The window capture
 * listener handles only the top layer before editor and canvas shortcuts run.
 */
export function useStudioEscapeLayer(
  open: boolean,
  onDismiss: () => void,
  options?: { trigger?: () => HTMLElement | null | undefined; enabled?: () => boolean }
) {
  const latest = useRef({ onDismiss, options })
  useLayoutEffect(() => { latest.current = { onDismiss, options } }, [onDismiss, options])

  useLayoutEffect(() => {
    if (!open) return
    const win = window
    let stack = layers.get(win)
    if (!stack) {
      stack = []
      layers.set(win, stack)
      win.addEventListener('keydown', dismissTopLayer, true)
    }
    const layer: EscapeLayer = {
      enabled: () => latest.current.options?.enabled?.() ?? true,
      dismiss: () => {
        const { onDismiss: dismiss, options: current } = latest.current
        const trigger = current?.trigger?.()
        dismiss()
        if (trigger?.isConnected && !trigger.closest('[inert], [hidden]')) trigger.focus({ preventScroll: true })
      }
    }
    stack.push(layer)
    return () => {
      const index = stack.indexOf(layer)
      if (index !== -1) stack.splice(index, 1)
      if (stack.length) return
      layers.delete(win)
      win.removeEventListener('keydown', dismissTopLayer, true)
    }
  }, [open])
}

function dismissTopLayer(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  const win = event.currentTarget as Window
  const layersInWindow = layers.get(win)
  const top = layersInWindow?.findLast(layer => layer.enabled())
  if (!top) return
  event.preventDefault()
  event.stopImmediatePropagation()
  if (!event.repeat) top.dismiss()
}
