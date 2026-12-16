import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Glass, type GlassProps } from '../src/index.js'
import {
  GlassLensBackdropHost,
  glassLensNeedsSlicePromotion,
  mountGlassLens,
  type GlassLensBaker,
  type GlassLensSliceableHost,
} from '../src/core/index.js'
import { normalizeGlassParams } from '../src/params.js'

function createMockElement(width = 240, height = 120) {
  const styles = new Map<string, { value: string; priority: string }>()
  const attrs = new Map<string, string>()
  const styleProxy = new Proxy(
    {
      getPropertyValue(prop: string) {
        return styles.get(prop)?.value ?? ''
      },
      getPropertyPriority(prop: string) {
        return styles.get(prop)?.priority ?? ''
      },
      setProperty(prop: string, value: string, priority = '') {
        styles.set(prop, { value, priority })
      },
      removeProperty(prop: string) {
        const prev = styles.get(prop)?.value ?? ''
        styles.delete(prop)
        return prev
      },
    } as unknown as CSSStyleDeclaration,
    {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && !(prop in target)) {
          return styles.get(prop)?.value ?? ''
        }
        return Reflect.get(target, prop, receiver)
      },
      set(_target, prop, value) {
        if (typeof prop === 'string') {
          styles.set(prop, { value: String(value), priority: '' })
          return true
        }
        return false
      },
    },
  )

  const element = {
    offsetWidth: width,
    offsetHeight: height,
    style: styleProxy,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
    setAttribute(name: string, value: string) {
      attrs.set(name, value)
    },
    removeAttribute(name: string) {
      attrs.delete(name)
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null
    },
    ownerDocument: {
      defaultView: {
        devicePixelRatio: 2,
        getComputedStyle: () => ({
          borderTopLeftRadius: '20px',
          borderTopRightRadius: '20px',
          borderBottomRightRadius: '0px',
          borderBottomLeftRadius: '0px',
          backgroundColor: styles.get('background-color')?.value ?? 'rgba(0, 0, 0, 0)',
          backgroundImage: 'none',
          overflowX: 'visible',
          overflowY: 'visible',
          position: 'relative',
          display: 'block',
          boxShadow: 'none',
          content: 'none',
        }),
      },
    },
  } as unknown as HTMLElement

  return { element, styles, attrs }
}

describe('Glass React component (SSR)', () => {
  test('renders safely on the server with polymorphic tags and preserves HTML id', () => {
    const html = renderToStaticMarkup(
      createElement<GlassProps<'button'>>(
        Glass,
        {
          as: 'button',
          id: 'cta-glass',
          filterId: 'hero-filter',
          preset: 'prism',
          refraction: 0.9,
          radius: 999,
          type: 'button',
          className: 'glass-btn',
        },
        'Install',
      ),
    )

    expect(html).toContain('<button ')
    expect(html).toContain('id="cta-glass"')
    expect(html).toContain('class="glass-btn"')
    expect(html).toContain('border-radius:999px')
    expect(html).toContain('>Install</button>')
    // Optical props must never leak as DOM attributes.
    expect(html).not.toContain('refraction=')
    expect(html).not.toContain('preset=')
    expect(html).not.toContain('filterId=')
  })

  test('applies ellipse 50% border-radius and respects explicit style.borderRadius override', () => {
    const circle = renderToStaticMarkup(createElement(Glass, { ellipse: true }, '+'))
    expect(circle).toContain('border-radius:50%')

    const overridden = renderToStaticMarkup(
      createElement(Glass, { radius: 999, style: { borderRadius: '12px' } }, 'Card'),
    )
    expect(overridden).toContain('border-radius:12px')
    expect(overridden).not.toContain('999px')
  })
})

describe('mountGlassLens lifecycle', () => {
  test('mounts in SVG mode with fallback backdrop-filter and restores inline styles on dispose', () => {
    const { element, styles } = createMockElement(300, 140)
    element.style.setProperty('backdrop-filter', 'blur(2px)')
    let bakeCalls = 0
    let cancelCalls = 0
    const mockBaker: GlassLensBaker = {
      bake() {
        bakeCalls += 1
        return new Promise(() => {})
      },
      bakeSafari() {
        return new Promise(() => {})
      },
      cancel() {
        cancelCalls += 1
      },
      dispose() {},
    }

    const handle = mountGlassLens(element, {
      id: 'unit-lens',
      renderer: 'svg',
      preset: 'frost',
      baker: mockBaker,
    })

    expect(handle.id).toBe('unit-lens')
    expect(handle.renderer).toBe('svg')
    expect(bakeCalls).toBe(1)
    expect(styles.get('backdrop-filter')?.value).toContain('blur(')
    expect(styles.get('background-color')?.value).toBe('rgba(255, 255, 255, 0.16)')

    handle.update({ frost: 20 })
    expect(bakeCalls).toBe(1)
    expect(styles.get('backdrop-filter')?.value).toContain('blur(8.4px)')
    expect(styles.get('background-color')?.value).toBe('rgba(255, 255, 255, 0.16)')

    handle.dispose()
    expect(cancelCalls).toBeGreaterThanOrEqual(1)
    expect(styles.get('backdrop-filter')?.value).toBe('blur(2px)')
    expect(styles.has('background-color')).toBe(false)
  })

  test('preserves author background color instead of overwriting with preset tint', () => {
    const { element, styles } = createMockElement(180, 44)
    element.style.setProperty('background-color', 'rgba(0, 136, 255, 0.8)')
    const mockBaker: GlassLensBaker = {
      bake: () => new Promise(() => {}),
      bakeSafari: () => new Promise(() => {}),
      cancel() {},
      dispose() {},
    }

    const handle = mountGlassLens(element, {
      renderer: 'svg',
      preset: 'clear',
      baker: mockBaker,
    })

    expect(styles.get('background-color')?.value).toBe('rgba(0, 136, 255, 0.8)')
    handle.dispose()
  })

  test('dispose restores a newer author tint and priority after another preset update', () => {
    const { element, styles } = createMockElement()
    const baker: GlassLensBaker = {
      bake: () => Promise.resolve(null),
      bakeSafari: () => Promise.resolve(null),
      cancel() {},
      dispose() {},
    }
    const lens = mountGlassLens(element, { renderer: 'svg', preset: 'clear', baker })
    element.style.setProperty('background-color', 'rebeccapurple', 'important')
    lens.update({ tint: 'white' })
    expect(styles.get('background-color')?.value).toBe('white')
    lens.dispose()
    expect(styles.get('background-color')).toEqual({ value: 'rebeccapurple', priority: 'important' })
  })

  test('coalesces CSS updates but snapshots orientation, replacement and disposal', () => {
    const { element } = createMockElement()
    const rotation = { rotation: 0, mirrored: false }
    let calls = 0
    const baker: GlassLensBaker = {
      bake() { calls++; return new Promise(() => {}) },
      bakeSafari() { return new Promise(() => {}) },
      cancel() {},
      dispose() {},
    }
    const handle = mountGlassLens(element, { renderer: 'svg', orientation: rotation, baker })
    handle.update({ saturation: 2, tint: 'red' })
    expect(calls).toBe(1)
    rotation.rotation = 30
    handle.update({ orientation: rotation })
    expect(calls).toBe(2)
    handle.update({ orientation: { ...rotation } })
    expect(calls).toBe(2)
    handle.update({ variants: ['full'] })
    handle.update({ variants: ['full'] })
    expect(calls).toBe(3)
    handle.dispose()
    handle.update({ id: 'late' })
    expect(calls).toBe(3)
  })

  test('failed automatic work is reported and the same request can retry', async () => {
    const { element } = createMockElement()
    const failure = new Error('encode failed')
    const errors: unknown[] = []
    const baker: GlassLensBaker = {
      bake: () => Promise.reject(failure),
      bakeSafari: () => Promise.resolve(null),
      cancel() {},
      dispose() {},
    }
    const h = mountGlassLens(element, { renderer: 'svg', baker, onBakeError: e => errors.push(e) })
    await Bun.sleep(0)
    h.update({})
    await Bun.sleep(0)
    expect(errors).toEqual([failure, failure])
    await expect(h.refresh()).rejects.toThrow('encode failed')
    h.dispose()
  })

  test('routes to safari overlay mode when renderer is safari', () => {
    const { element, attrs } = createMockElement(220, 96)
    let safariBakeCalls = 0
    const mockBaker: GlassLensBaker = {
      bake: () => new Promise(() => {}),
      bakeSafari() {
        safariBakeCalls += 1
        return new Promise(() => {})
      },
      cancel() {},
      dispose() {},
    }

    const handle = mountGlassLens(element, {
      renderer: 'safari',
      preset: 'clear',
      baker: mockBaker,
    })

    expect(handle.renderer).toBe('safari')
    expect(safariBakeCalls).toBe(1)
    expect(attrs.get('data-glascii-safari-host')).toBe('1')

    handle.dispose()
    expect(attrs.has('data-glascii-safari-host')).toBe(false)
  })
})

describe('glassLensNeedsSlicePromotion & GlassLensBackdropHost 9-slice live resize', () => {
  test('glassLensNeedsSlicePromotion triggers when stretching past a missing slice axis', () => {
    const unsliced: GlassLensSliceableHost = {
      getSlices: () => null,
      getBakedBox: () => ({ width: 160, height: 120 }),
    }
    expect(glassLensNeedsSlicePromotion(unsliced, 160, 120)).toBe(false)
    expect(glassLensNeedsSlicePromotion(unsliced, 220, 120)).toBe(true)

    const colOnly: GlassLensSliceableHost = {
      getSlices: () => ({
        width: 240,
        height: 120,
        bakedWidth: 240,
        bakedHeight: 120,
        atlasWidth: 180,
        atlasHeight: 120,
        columns: { start: 80, end: 160 },
        rows: null,
      }),
      getBakedBox: () => ({ width: 240, height: 120 }),
    }
    expect(glassLensNeedsSlicePromotion(colOnly, 480, 120)).toBe(false)
    expect(glassLensNeedsSlicePromotion(colOnly, 240, 200)).toBe(true)

    const bothAxes: GlassLensSliceableHost = {
      getSlices: () => ({
        width: 300,
        height: 200,
        bakedWidth: 300,
        bakedHeight: 200,
        atlasWidth: 180,
        atlasHeight: 140,
        columns: { start: 80, end: 220 },
        rows: { start: 60, end: 140 },
      }),
      getBakedBox: () => ({ width: 300, height: 200 }),
    }
    expect(glassLensNeedsSlicePromotion(bothAxes, 640, 420)).toBe(false)
  })

  test('GlassLensBackdropHost forwards sliceMaps option to baker and stretches 9-sliced SVG in 1:1 user space', async () => {
    const bakeSliceFlags: boolean[] = []
    const slices = {
      width: 300,
      height: 200,
      bakedWidth: 300,
      bakedHeight: 200,
      atlasWidth: 160,
      atlasHeight: 140,
      columns: { start: 70, end: 230 },
      rows: { start: 60, end: 140 },
    }
    const fakeBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' })
    const mockBaker: GlassLensBaker = {
      bake(_slot, _input, options) {
        bakeSliceFlags.push(options?.slice === true)
        return Promise.resolve({
          width: 300,
          height: 200,
          displacement: fakeBlob,
          displacementY: options?.slice ? fakeBlob : null,
          light: fakeBlob,
          shade: null,
          shadowShade: false,
          maxOffset: 28,
          lightMax: 0.9,
          shadeMax: 0,
          ...(options?.slice ? { slices } : {}),
        })
      },
      bakeSafari: () => new Promise(() => {}),
      cancel() {},
      dispose() {},
    }

    const origDocument = globalThis.document
    const origImage = globalThis.Image
    const origUrl = globalThis.URL
    const origCreateObjectURL = URL.createObjectURL
    const origRevokeObjectURL = URL.revokeObjectURL

    interface MockDomNode {
      tagName: string
      style: CSSStyleDeclaration
      attrs: Map<string, string>
      styleMap: Map<string, string>
      children: MockDomNode[]
      firstChild: MockDomNode | null
      isConnected: boolean
      innerHTML: string
      setAttribute(k: string, v: string): void
      getAttribute(k: string): string | null
      removeAttribute(k: string): void
      insertBefore(child: MockDomNode): MockDomNode
      prepend(child: MockDomNode): void
      remove(): void
      querySelector(): null
      getBoundingClientRect(): DOMRect
    }

    const makeMockDomNode = (tag: string): MockDomNode => {
      const attrs = new Map<string, string>()
      const styleMap = new Map<string, string>()
      let innerHtml = ''
      const children: MockDomNode[] = []
      const style = new Proxy(
        {
          cssText: '',
          setProperty(k: string, v: string) {
            styleMap.set(k, v)
          },
          getPropertyValue(k: string) {
            return styleMap.get(k) ?? ''
          },
          getPropertyPriority() {
            return ''
          },
          removeProperty(k: string) {
            styleMap.delete(k)
          },
        } as unknown as CSSStyleDeclaration,
        {
          set(target, prop, value) {
            if (typeof prop === 'string') {
              styleMap.set(prop, String(value))
              ;(target as unknown as Record<string, unknown>)[prop] = value
            }
            return true
          },
          get(target, prop) {
            if (typeof prop === 'string' && prop in target) {
              return (target as unknown as Record<string, unknown>)[prop]
            }
            return typeof prop === 'string' ? (styleMap.get(prop) ?? '') : undefined
          },
        },
      )
      const node: MockDomNode = {
        tagName: tag.toUpperCase(),
        style,
        attrs,
        styleMap,
        children,
        firstChild: null,
        isConnected: true,
        get innerHTML() {
          return innerHtml
        },
        set innerHTML(html: string) {
          innerHtml = html
        },
        setAttribute(k: string, v: string) {
          attrs.set(k, v)
        },
        getAttribute(k: string) {
          return attrs.get(k) ?? null
        },
        removeAttribute(k: string) {
          attrs.delete(k)
        },
        insertBefore(child: MockDomNode) {
          children.unshift(child)
          node.firstChild = children[0] ?? null
          return child
        },
        prepend(child: MockDomNode) {
          children.unshift(child)
          node.firstChild = children[0] ?? null
        },
        remove() {},
        querySelector() {
          return null
        },
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          right: 300,
          bottom: 200,
          width: 300,
          height: 200,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      }
      return node
    }

    const hostEl = makeMockDomNode('div')
    const mockDoc = {
      createElement: (tag: string) => makeMockDomNode(tag),
      defaultView: {
        getComputedStyle: () => ({ position: 'relative' }),
      },
    }
    ;(hostEl as unknown as { ownerDocument: unknown }).ownerDocument = mockDoc

    let blobSeq = 0
    URL.createObjectURL = () => `blob:unit-${++blobSeq}`
    URL.revokeObjectURL = () => {}
    globalThis.document = mockDoc as unknown as Document
    globalThis.Image = class {
      src = ''
      decode() {
        return Promise.resolve()
      }
    } as unknown as typeof Image

    try {
      const host = new GlassLensBackdropHost('unit-backdrop-9slice', {
        baker: mockBaker,
        mapUrls: 'object',
        sliceMaps: true,
        scene: {
          renderMarkup: () => '<rect x="0" y="0" width="100" height="100" fill="#fff"/>',
          sync() {},
        },
      })
      host.attach(hostEl as unknown as HTMLElement)

      const updated = await host.update({
        width: 300,
        height: 200,
        density: 1,
        corners: { topLeft: 32, topRight: 32, bottomRight: 32, bottomLeft: 32 },
        lens: normalizeGlassParams({}),
      })

      expect(updated).toBe(true)
      expect(bakeSliceFlags).toEqual([true])
      expect(host.getSlices()).toEqual(slices)
      expect(host.getBakedBox()).toEqual({ width: 300, height: 200 })

      const layer = hostEl.children[0]
      expect(layer).toBeDefined()
      expect(layer?.innerHTML).toContain('viewBox="0 0 300 200"')
      expect(layer?.innerHTML).toContain('feOffset')

      const stretched = host.stretchTo(520, 340, {
        topLeft: 32,
        topRight: 32,
        bottomRight: 32,
        bottomLeft: 32,
      })
      expect(stretched).toBe(true)
      // Stretching must not trigger another bake.
      expect(bakeSliceFlags).toEqual([true])
      expect(layer?.innerHTML).toContain('viewBox="0 0 520 340"')
      expect(layer?.style.clipPath).toContain('32px')

      host.dispose()

      const unslicedHost = new GlassLensBackdropHost('unit-backdrop-unsliced', {
        baker: mockBaker,
        mapUrls: 'object',
        scene: {
          renderMarkup: () => '<rect x="0" y="0" width="100" height="100" fill="#fff"/>',
          sync() {},
        },
      })
      unslicedHost.attach(hostEl as unknown as HTMLElement)
      await unslicedHost.update({
        width: 300,
        height: 200,
        density: 1,
        corners: { topLeft: 32, topRight: 32, bottomRight: 32, bottomLeft: 32 },
        lens: normalizeGlassParams({}),
      })
      expect(bakeSliceFlags).toEqual([true, false])
      expect(unslicedHost.getSlices()).toBeNull()
      const base = {
        width: 300, height: 200, density: 1,
        corners: { topLeft: 32, topRight: 32, bottomRight: 32, bottomLeft: 32 },
        lens: normalizeGlassParams({}),
      }
      const stale = unslicedHost.update({ ...base, width: 400 })
      expect(await unslicedHost.update(base)).toBe(true)
      expect(await stale).toBe(false)
      expect(unslicedHost.getBakedBox()?.width).toBe(300)
      const beforeRotation = bakeSliceFlags.length
      for (const rotation of [15, 30, 30]) {
        await unslicedHost.update({ ...base, orientation: { rotation, mirrored: false } })
      }
      expect(bakeSliceFlags.length - beforeRotation).toBe(2)
      unslicedHost.dispose()
    } finally {
      globalThis.document = origDocument
      globalThis.Image = origImage
      URL.createObjectURL = origCreateObjectURL
      URL.revokeObjectURL = origRevokeObjectURL
      globalThis.URL = origUrl
    }
  })
})
