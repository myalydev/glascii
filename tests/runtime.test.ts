import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Glass, type GlassProps } from '../src/index.js'
import { mountGlassLens, type GlassLensBaker } from '../src/core/index.js'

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
          backgroundColor: 'rgba(0, 0, 0, 0)',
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
    expect(styles.get('background')?.value).toBe('rgba(255, 255, 255, 0.16)')

    handle.update({ frost: 20 })
    expect(bakeCalls).toBe(2)

    handle.dispose()
    expect(cancelCalls).toBeGreaterThanOrEqual(1)
    expect(styles.get('backdrop-filter')?.value).toBe('blur(2px)')
    expect(styles.has('background')).toBe(false)
  })

  test('preserves author background color instead of overwriting with preset tint', () => {
    const { element, styles } = createMockElement(180, 44)
    element.style.setProperty('backgroundColor', 'rgba(0, 136, 255, 0.8)')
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

    expect(styles.has('background')).toBe(false)
    handle.dispose()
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
