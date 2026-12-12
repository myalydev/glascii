import { expect, test } from 'bun:test'
import { watchSize } from '../src/core/visibility.js'

test('resize observation shares a document, isolates failures and releases the final listener', () => {
  let created = 0
  let disconnected = 0
  let notify!: (entries: { target: HTMLElement }[]) => void
  const targets = new Set<Element>()
  const errors: unknown[] = []
  class Observer {
    constructor(callback: typeof notify) {
      created++
      notify = callback
    }
    observe(target: Element) {
      targets.add(target)
    }
    unobserve(target: Element) {
      targets.delete(target)
    }
    disconnect() {
      disconnected++
    }
  }
  const ownerDocument = {
    defaultView: { ResizeObserver: Observer, reportError: (error: unknown) => errors.push(error) },
  }
  const a = { ownerDocument } as unknown as HTMLElement
  const b = { ownerDocument } as unknown as HTMLElement
  const calls: string[] = []
  const failed = new Error('scene failed')
  const first = watchSize(a, () => {
    throw failed
  })
  const second = watchSize(a, () => calls.push('a'))
  const third = watchSize(b, () => calls.push('b'))
  expect(created).toBe(1)
  expect(targets.size).toBe(2)
  notify([{ target: a }, { target: b }])
  expect(errors).toEqual([failed])
  expect(calls).toEqual(['a', 'b'])
  first?.()
  first?.()
  expect(targets.has(a)).toBe(true)
  second?.()
  expect(targets.has(a)).toBe(false)
  expect(disconnected).toBe(0)
  notify([{ target: a }, { target: b }])
  expect(calls).toEqual(['a', 'b', 'b'])
  third?.()
  expect(disconnected).toBe(1)
  expect(targets.size).toBe(0)
})
