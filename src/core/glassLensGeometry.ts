// Superellipse SDFs, outward edge normals, and light travel orientation.

export interface GlassLensCorners {
  topLeft: number
  topRight: number
  bottomRight: number
  bottomLeft: number
}

// Superellipse exponents for convex CSS `corner-shape` keywords (|x|^n + |y|^n = 1).
const GLASS_LENS_CORNER_EXPONENTS = { round: 2, squircle: 4, bevel: 1 } as const

export type GlassLensCornerShape = keyof typeof GLASS_LENS_CORNER_EXPONENTS
export type GlassLensCornerExponent = (typeof GLASS_LENS_CORNER_EXPONENTS)[GlassLensCornerShape]

export function glassLensCornerExponent(shape: GlassLensCornerShape | undefined): GlassLensCornerExponent {
  return GLASS_LENS_CORNER_EXPONENTS[shape ?? 'round']
}

export interface GlassLensOrientation {
  rotation: number
  mirrored: boolean
}

/** Light travel direction in layer-local radians (y down; 0° = from top, clockwise). */
export function glassLensLightTravel(lightAngle: number, orientation?: GlassLensOrientation): number {
  const local = orientation ? lightAngle - orientation.rotation : lightAngle
  return ((orientation?.mirrored ? -local : local) * Math.PI) / 180 + Math.PI / 2
}

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x))
export const smoothStep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Reusable per-texel scratch buffer to avoid millions of tuple allocations during baking.
export interface GlassLensGeometryScratch {
  ownerRadius: number
  ownerSx: number
  ownerSy: number
  normalX: number
  normalY: number
}

export function createGlassLensGeometryScratch(): GlassLensGeometryScratch {
  return { ownerRadius: 0, ownerSx: 1, ownerSy: 1, normalX: 0, normalY: 0 }
}

function cornerRadius(px: number, py: number, c: GlassLensCorners): number {
  if (py >= 0) return px >= 0 ? c.bottomRight : c.bottomLeft
  return px >= 0 ? c.topRight : c.topLeft
}

// First-order signed distance (F - r) / |∇F| inside a corner's r×r square; exact for n=1,2.
function cornerCurveDistance(qx: number, qy: number, r: number, n: GlassLensCornerExponent): number | null {
  if (qx <= 0 || qy <= 0) return null
  if (n === 2) return Math.sqrt(qx * qx + qy * qy) - r
  if (n === 1) return (qx + qy - r) / Math.SQRT2
  const ax = qx * qx * qx
  const ay = qy * qy * qy
  const f = Math.sqrt(Math.sqrt(qx * ax + qy * ay))
  return ((f - r) * (f * f * f)) / Math.sqrt(ax * ax + ay * ay)
}

function cutByCorner(
  px: number,
  py: number,
  hx: number,
  hy: number,
  r: number,
  sx: number,
  sy: number,
  n: GlassLensCornerExponent,
  d: number,
  out: GlassLensGeometryScratch,
): number {
  if (r <= 0) return d
  const curve = cornerCurveDistance(sx * px - hx + r, sy * py - hy + r, r, n)
  if (curve === null || curve < d) return d
  out.ownerRadius = r
  out.ownerSx = sx
  out.ownerSy = sy
  return curve
}

export function lensDistance(
  px: number,
  py: number,
  hx: number,
  hy: number,
  c: GlassLensCorners,
  n: GlassLensCornerExponent,
  quadrantsOnly: boolean,
  out: GlassLensGeometryScratch,
): number {
  const bx = Math.abs(px) - hx
  const by = Math.abs(py) - hy
  const box = bx > 0
    ? (by > 0 ? Math.sqrt(bx * bx + by * by) : bx)
    : (by > 0 ? by : Math.max(bx, by))
  out.ownerRadius = cornerRadius(px, py, c)
  out.ownerSx = px >= 0 ? 1 : -1
  out.ownerSy = py >= 0 ? 1 : -1
  if (quadrantsOnly) return cutByCorner(px, py, hx, hy, out.ownerRadius, out.ownerSx, out.ownerSy, n, box, out)
  // Unrolled across all four corners so radii exceeding min(hx, hy) (e.g. tombstones) avoid per-texel array allocs.
  let d = cutByCorner(px, py, hx, hy, c.topLeft, -1, -1, n, box, out)
  d = cutByCorner(px, py, hx, hy, c.topRight, 1, -1, n, d, out)
  d = cutByCorner(px, py, hx, hy, c.bottomRight, 1, 1, n, d, out)
  return cutByCorner(px, py, hx, hy, c.bottomLeft, -1, 1, n, d, out)
}

export function roundedBoxDistance(
  px: number,
  py: number,
  hx: number,
  hy: number,
  c: GlassLensCorners,
  n: GlassLensCornerExponent,
): number {
  const radius = cornerRadius(px, py, c)
  const qx = Math.abs(px) - hx + radius
  const qy = Math.abs(py) - hy + radius
  const curve = radius > 0 ? cornerCurveDistance(qx, qy, radius, n) : null
  if (curve !== null) return curve
  const box = qx > 0
    ? (qy > 0 ? Math.sqrt(qx * qx + qy * qy) : qx)
    : (qy > 0 ? qy : Math.max(qx, qy))
  return box - radius
}

// First-order signed distance F / |∇F| to the inscribed ellipse (negative inside).
export function ellipseDistance(px: number, py: number, hx: number, hy: number): number {
  const ux = px / hx
  const uy = py / hy
  const length = Math.sqrt(ux * ux + uy * uy)
  if (length <= 1e-9) return -Math.min(hx, hy)
  const gx = ux / hx
  const gy = uy / hy
  return ((length - 1) * length) / Math.sqrt(gx * gx + gy * gy)
}

export function ellipseNormal(px: number, py: number, hx: number, hy: number, out: GlassLensGeometryScratch): void {
  const gx = px / (hx * hx)
  const gy = py / (hy * hy)
  const lengthSquared = gx * gx + gy * gy
  if (lengthSquared <= 1e-20) {
    out.normalX = 0
    out.normalY = 0
    return
  }
  const inverse = 1 / Math.sqrt(lengthSquared)
  out.normalX = gx * inverse
  out.normalY = gy * inverse
}

export function edgeNormal(
  px: number,
  py: number,
  hx: number,
  hy: number,
  radius: number,
  ownRadius: number,
  bevel: number,
  n: GlassLensCornerExponent,
  sx: number,
  sy: number,
  out: GlassLensGeometryScratch,
): void {
  out.normalX = 0
  out.normalY = 0
  const r = Math.max(ownRadius, Math.min(hx, hy, radius))
  const qx = sx * px - (hx - r)
  const qy = sy * py - (hy - r)
  const flatBelow = radius <= bevel ? -bevel : 0
  if (Math.max(qx, qy) <= flatBelow) return
  const corner = qx > 0 && qy > 0
  if (corner && n === 1) {
    out.normalX = Math.SQRT1_2 * sx
    out.normalY = Math.SQRT1_2 * sy
    return
  }
  const lift = Math.max(-Math.min(qx, qy), 0)
  const lx = corner ? (n === 2 ? qx : qx * qx * qx) : qx + lift
  const ly = corner ? (n === 2 ? qy : qy * qy * qy) : qy + lift
  const lengthSquared = lx * lx + ly * ly
  if (lengthSquared <= 1e-10) return
  const inverse = 1 / Math.sqrt(lengthSquared)
  out.normalX = lx * inverse * sx
  out.normalY = ly * inverse * sy
}
