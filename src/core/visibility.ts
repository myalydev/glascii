// Native observers are shared per document. Unregistering one handle must
// leave other lenses on the same element and elsewhere in the tree intact.
type Listener = () => void
type Observer = IntersectionObserver | ResizeObserver
interface Group {
  observer: Observer
  targets: WeakMap<Element, Set<Listener>>
  size: number
}

function sharedObserver(
  create: (view: Window & typeof globalThis, notify: (target: Element) => void) => Observer | null,
  options?: ResizeObserverOptions,
) {
  const groups = new WeakMap<Document, Group>()
  return (element: HTMLElement, listener: Listener): (() => void) | null => {
    const doc = element.ownerDocument
    const view = doc.defaultView
    if (!view) return null
    let group = groups.get(doc)
    if (!group) {
      const targets = new WeakMap<Element, Set<Listener>>()
      const observer = create(view, (target) => {
        const listeners = targets.get(target)
        if (!listeners) return
        for (const run of listeners) {
          try {
            run()
          } catch (error) {
            // A failed custom scene must not block the remaining notifications.
            view.reportError(error)
          }
        }
      })
      if (!observer) return null
      group = { observer, targets, size: 0 }
      groups.set(doc, group)
    }
    const { targets, observer } = group
    let listeners = targets.get(element)
    if (!listeners) {
      listeners = new Set()
      targets.set(element, listeners)
      group.size++
      observer.observe(element, options)
    }
    listeners.add(listener)
    return () => {
      if (!listeners.delete(listener) || listeners.size) return
      observer.unobserve(element)
      targets.delete(element)
      if (--group.size === 0) {
        observer.disconnect()
        groups.delete(doc)
      }
    }
  }
}

export const whenNearViewport = sharedObserver((view, notify) => {
  if (!view.IntersectionObserver) return null
  return new view.IntersectionObserver(
    (entries) => {
      for (const entry of entries) if (entry.isIntersecting) notify(entry.target)
    },
    { rootMargin: '256px' },
  )
})

export const watchSize = sharedObserver(
  (view, notify) => {
    if (!view.ResizeObserver) return null
    return new view.ResizeObserver((entries) => {
      for (const entry of entries) notify(entry.target)
    })
  },
  { box: 'border-box' },
)
