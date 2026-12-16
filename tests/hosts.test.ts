import { expect, test } from 'bun:test'
import {
  computeBackdropImageRect,
  computeOverlayImageRect,
  GlassLensBackdropHost,
  GlassLensFilter,
  GlassLensSafariOverlay,
  type GlassLensBaker,
} from '../src/core/index.js'
import { GLASS_PRESETS } from '../src/presets.js'

test('backdrop and overlay share the lens coordinate space after a CSS scale', () => {
  const input = {
    plateLeft: 10,
    plateTop: 20,
    plateWidth: 300,
    plateHeight: 200,
    naturalWidth: 200,
    naturalHeight: 100,
    lensLeft: 50,
    lensTop: 60,
    lensWidth: 200,
    lensHeight: 100,
    viewWidth: 100,
    viewHeight: 50,
  }
  const image = (objectFit: string, objectPosition: string) =>
    computeBackdropImageRect({ ...input, objectFit, objectPosition })
  expect(image('contain', 'center calc(50% - 5px)')).toEqual({
    x: -20,
    y: -10,
    width: 150,
    height: 75,
  })
  expect(image('cover', 'right center')).toEqual({ x: -70, y: -20, width: 200, height: 100 })
  expect(image('scale-down', 'left bottom')).toEqual({ x: -20, y: 30, width: 100, height: 50 })
  expect(image('fill', 'center')).toEqual(
    computeOverlayImageRect(
      { left: 10, top: 20, width: 300, height: 200 },
      { left: 50, top: 60, width: 200, height: 100 },
      100,
      50,
    ),
  )
})

test('each host rejects late bakes independently, even when the baker ignores cancellation', async () => {
  const slots = new Set<string>()
  const cancellations: string[] = []
  const baker: GlassLensBaker = {
    bake(slot) {
      slots.add(slot)
      return Promise.resolve({
        width: 80,
        height: 40,
        displacement: new Blob(),
        displacementY: null,
        light: null,
        shade: null,
        maxOffset: 2,
        lightMax: 1,
        shadeMax: 1,
        shadowShade: false,
      })
    },
    bakeSafari(slot) {
      slots.add(slot)
      return Promise.resolve({ width: 80, height: 40, light: null, bevelMask: null, bevelBg: null })
    },
    cancel(slot) {
      cancellations.push(slot)
    },
    dispose() {
      throw new Error('Hosts must leave shared bakers alive')
    },
  }
  const options = { baker, mapUrls: 'object' } as const
  const input = {
    width: 80,
    height: 40,
    density: 1,
    lens: GLASS_PRESETS.clear.params,
    corners: { topLeft: 4, topRight: 4, bottomRight: 4, bottomLeft: 4 },
  }
  const hosts = [
    new GlassLensFilter('shared', options),
    new GlassLensBackdropHost('shared', options),
    new GlassLensSafariOverlay('shared', options),
    new GlassLensFilter('shared', options),
  ]
  const cancelled = hosts.map((host) => host.update(input))
  for (const host of hosts) host.cancelPendingUpdate()
  expect(slots.size).toBe(hosts.length)
  expect(cancellations).toEqual(Array.from(slots))
  expect(await Promise.all(cancelled)).toEqual(hosts.map(() => false))

  const late = hosts.map((host) => host.update(input))
  for (const host of hosts) {
    host.dispose()
    host.dispose()
  }
  for (const host of hosts) expect(await host.update(input)).toBe(false)
  expect(await Promise.all(late)).toEqual(hosts.map(() => false))
  expect(cancellations).toHaveLength(2 * hosts.length)
})
