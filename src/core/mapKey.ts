import type { GlassLensFieldInput } from './glassLensField.js'
import type { GlassParams } from '../params.js'

// The size is deliberately separate. An analytical atlas can span several sizes.
// Keep exact density and geometry. Even tiny differences can change the rounded grid.
export function opticalKey(
  input: Omit<GlassLensFieldInput, 'params'>,
  p: GlassParams,
  overlay = false,
): string {
  const { corners: c, orientation: o } = input
  return JSON.stringify([
    input.density,
    input.displacementStrips === true,
    c.topLeft,
    c.topRight,
    c.bottomRight,
    c.bottomLeft,
    input.cornerShape ?? 'round',
    input.ellipse === true,
    o?.rotation ?? 0,
    o?.mirrored ?? false,
    p.lightAngle,
    p.lightIntensity,
    p.refraction,
    p.depth,
    p.splay,
    overlay ? p.dispersion : (input.innerShadows ?? []),
  ])
}
