export interface CornerRadii {
  topLeft: number
  topRight: number
  bottomRight: number
  bottomLeft: number
}

export interface CornerBox {
  width: number
  height: number
}

function sanitizeRadius(radius: number): number {
  return Number.isFinite(radius) && radius > 0 ? radius : 0
}

/** CSS Backgrounds 3 §5.5 radius scaling so adjacent corners never overlap. */
export function resolveCssCornerRadii(
  radii: CornerRadii,
  box: CornerBox | undefined,
): CornerRadii {
  const clean: CornerRadii = {
    topLeft: sanitizeRadius(radii.topLeft),
    topRight: sanitizeRadius(radii.topRight),
    bottomRight: sanitizeRadius(radii.bottomRight),
    bottomLeft: sanitizeRadius(radii.bottomLeft),
  }
  if (!box) return clean
  const width = Number.isFinite(box.width) ? box.width : null
  const height = Number.isFinite(box.height) ? box.height : null
  if ((width !== null && width <= 0) || (height !== null && height <= 0)) {
    return { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 }
  }
  let factor = 1
  if (width !== null) {
    const top = clean.topLeft + clean.topRight
    const bottom = clean.bottomLeft + clean.bottomRight
    if (top > 0) factor = Math.min(factor, width / top)
    if (bottom > 0) factor = Math.min(factor, width / bottom)
  }
  if (height !== null) {
    const left = clean.topLeft + clean.bottomLeft
    const right = clean.topRight + clean.bottomRight
    if (left > 0) factor = Math.min(factor, height / left)
    if (right > 0) factor = Math.min(factor, height / right)
  }
  if (factor >= 1) return clean
  return {
    topLeft: clean.topLeft * factor,
    topRight: clean.topRight * factor,
    bottomRight: clean.bottomRight * factor,
    bottomLeft: clean.bottomLeft * factor,
  }
}
