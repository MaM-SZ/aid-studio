const reveals = new WeakMap<HTMLElement, Animation>()

/** Run once when chrome gains an anchor. Canvas positioning stays independent of its reveal. */
export function revealStudioCanvasChrome(element: HTMLElement | null, placement: 'top' | 'bottom' | 'center') {
  if (!element || typeof element.animate !== 'function') return
  reveals.get(element)?.cancel()
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const offset = placement === 'top' ? 5 : -5
  reveals.set(element, element.animate(
    [{ opacity: 0, translate: '0 ' + offset + 'px' }, { opacity: 1, translate: 'none' }],
    { duration: 170, easing: 'cubic-bezier(.23, 1, .32, 1)' }
  ))
}
