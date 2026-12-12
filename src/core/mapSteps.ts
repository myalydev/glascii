import { MIN_RUN_LINES } from './pieces.js'
import type { GlassLensCorners } from './glassLensGeometry.js'

// Outside the corner and bevel bands, a straight edge repeats along its tangent.
// Leave an extra sample on both sides to absorb pixel-grid rounding.
export function straightEdgeRuns(
  width: number,
  height: number,
  corners: GlassLensCorners,
  reach: number,
  density: number,
) {
  const r = corners.topLeft
  // A quadrant change must not change the normal or owner radius.
  const uniform = r === corners.topRight && r === corners.bottomLeft && r === corners.bottomRight
  const inset = uniform ? Math.ceil(Math.max(r, reach) * density) + 2 : Infinity
  return {
    x: width - 2 * inset >= MIN_RUN_LINES ? inset : -1,
    y: height - 2 * inset >= MIN_RUN_LINES ? inset : Infinity,
  }
}

export const NO_RUNS = { x: -1, y: Infinity }

export function runStepsSync<T>(steps: Generator<void, T>): T {
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

export async function runStepsCooperatively<T>(
  steps: Generator<void, T>,
  signal?: AbortSignal,
): Promise<T> {
  const scheduler = (
    globalThis as typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }
  ).scheduler
  let started = performance.now()
  while (true) {
    signal?.throwIfAborted()
    const step = steps.next()
    if (step.done) return step.value
    if (performance.now() - started < 4) continue
    if (scheduler?.yield) await scheduler.yield()
    else await new Promise<void>((resolve) => setTimeout(resolve, 0))
    started = performance.now()
  }
}
