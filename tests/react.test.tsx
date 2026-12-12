import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Glass } from '../src/index.js'

describe('Glass JSX ergonomics', () => {
  test('infers polymorphic tag props in TSX and renders clean markup', () => {
    const html = renderToStaticMarkup(
      <Glass
        as="button"
        type="submit"
        id="submit-glass"
        preset="clear"
        refraction={0.9}
        dispersion={0.7}
        radius={999}
        sliceMaps
        lazy
        onClick={() => {}}
      >
        Submit
      </Glass>,
    )

    expect(html).toContain('<button ')
    expect(html).toContain('type="submit"')
    expect(html).toContain('id="submit-glass"')
    expect(html).toContain('border-radius:999px')
    expect(html).toContain('>Submit</button>')
    expect(html).not.toContain('sliceMaps')
    expect(html).not.toContain('lazy')
  })

  test('defaults to div and supports nested children', () => {
    const html = renderToStaticMarkup(
      <Glass preset="frost" radius={{ topLeft: 24, topRight: 24, bottomRight: 0, bottomLeft: 0 }}>
        <span>Sheet</span>
      </Glass>,
    )

    expect(html).toContain('<div ')
    expect(html).toContain('border-radius:24px 24px 0px 0px')
    expect(html).toContain('<span>Sheet</span></div>')
  })

  test('forwards native disabled on buttons while keeping lensDisabled off the DOM', () => {
    const html = renderToStaticMarkup(
      <Glass as="button" type="button" disabled lensDisabled preset="clear" radius={999}>
        Locked
      </Glass>,
    )

    expect(html).toContain('<button ')
    expect(html).toContain('disabled=""')
    expect(html).not.toContain('lensDisabled')
    expect(html).toContain('>Locked</button>')
  })
})
