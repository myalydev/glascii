'use client'

import {
  createElement,
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ForwardedRef,
  type ReactElement,
  type Ref,
} from 'react'
import {
  mountGlassLens,
  type GlassLensHandle,
  type GlassRadius,
  type MountGlassLensOptions,
} from './mount.js'

export type GlassElementTag = keyof HTMLElementTagNameMap

export interface GlassOwnProps extends Omit<MountGlassLensOptions, 'id'> {
  /** Custom SVG `<filter>` ID prefix (keeps the standard HTML `id` prop on the host element). */
  readonly filterId?: string
  /** Disable optical lens mounting while keeping native HTML `disabled` available on form controls like `<button>`. */
  readonly lensDisabled?: boolean
}

export type GlassProps<T extends GlassElementTag = 'div'> = GlassOwnProps & {
  /** Underlying HTML element tag (defaults to `'div'`). */
  readonly as?: T
  readonly ref?: Ref<HTMLElementTagNameMap[T]>
} & Omit<ComponentPropsWithoutRef<T>, keyof GlassOwnProps | 'as' | 'ref'>

function assignRef<T>(ref: ForwardedRef<T> | undefined, value: T | null): void {
  if (!ref) return
  if (typeof ref === 'function') {
    ref(value)
    return
  }
  ref.current = value
}

function formatRadiusStyle(
  radius: GlassRadius | undefined,
  ellipse: boolean | undefined,
): string | undefined {
  if (ellipse) return '50%'
  if (typeof radius === 'number') {
    return Number.isFinite(radius) && radius >= 0 ? `${radius}px` : undefined
  }
  if (radius) {
    return `${radius.topLeft}px ${radius.topRight}px ${radius.bottomRight}px ${radius.bottomLeft}px`
  }
  return undefined
}

const GlassInner = forwardRef<HTMLElement, GlassProps<GlassElementTag>>(function Glass(
  {
    as,
    preset,
    refraction,
    depth,
    dispersion,
    frost,
    lightAngle,
    lightIntensity,
    splay,
    radius,
    cornerShape,
    ellipse,
    orientation,
    sliceMaps,
    saturation,
    tint,
    backdrop,
    backdropOverlay,
    backdropScene,
    innerShadows,
    motion,
    variants,
    density,
    renderer,
    mapUrls,
    filterId,
    baker,
    lensDisabled,
    style,
    children,
    ...rest
  },
  forwardedRef,
) {
  const tag: GlassElementTag = as ?? 'div'
  const [hostElement, setHostElement] = useState<HTMLElement | null>(null)
  const handleRef = useRef<GlassLensHandle | null>(null)
  const mountedOptionsRef = useRef<MountGlassLensOptions | null>(null)

  const lensOptions = useMemo<MountGlassLensOptions>(
    () => ({
      ...(preset !== undefined ? { preset } : {}),
      ...(refraction !== undefined ? { refraction } : {}),
      ...(depth !== undefined ? { depth } : {}),
      ...(dispersion !== undefined ? { dispersion } : {}),
      ...(frost !== undefined ? { frost } : {}),
      ...(lightAngle !== undefined ? { lightAngle } : {}),
      ...(lightIntensity !== undefined ? { lightIntensity } : {}),
      ...(splay !== undefined ? { splay } : {}),
      ...(radius !== undefined ? { radius } : {}),
      ...(cornerShape !== undefined ? { cornerShape } : {}),
      ...(ellipse !== undefined ? { ellipse } : {}),
      ...(orientation !== undefined ? { orientation } : {}),
      ...(sliceMaps !== undefined ? { sliceMaps } : {}),
      ...(saturation !== undefined ? { saturation } : {}),
      ...(tint !== undefined ? { tint } : {}),
      ...(backdrop !== undefined ? { backdrop } : {}),
      ...(backdropOverlay !== undefined ? { backdropOverlay } : {}),
      ...(backdropScene !== undefined ? { backdropScene } : {}),
      ...(innerShadows !== undefined ? { innerShadows } : {}),
      ...(motion !== undefined ? { motion } : {}),
      ...(variants !== undefined ? { variants } : {}),
      ...(density !== undefined ? { density } : {}),
      ...(renderer !== undefined ? { renderer } : {}),
      ...(mapUrls !== undefined ? { mapUrls } : {}),
      ...(filterId !== undefined ? { id: filterId } : {}),
      ...(baker !== undefined ? { baker } : {}),
    }),
    [
      preset,
      refraction,
      depth,
      dispersion,
      frost,
      lightAngle,
      lightIntensity,
      splay,
      radius,
      cornerShape,
      ellipse,
      orientation,
      sliceMaps,
      saturation,
      tint,
      backdrop,
      backdropOverlay,
      backdropScene,
      innerShadows,
      motion,
      variants,
      density,
      renderer,
      mapUrls,
      filterId,
      baker,
    ],
  )

  const latestOptionsRef = useRef<MountGlassLensOptions>(lensOptions)
  latestOptionsRef.current = lensOptions

  useEffect(() => {
    if (!hostElement || lensDisabled) return
    const initial: MountGlassLensOptions = {
      ...latestOptionsRef.current,
      ...(sliceMaps !== undefined ? { sliceMaps } : {}),
      ...(renderer !== undefined ? { renderer } : {}),
      ...(mapUrls !== undefined ? { mapUrls } : {}),
      ...(baker !== undefined ? { baker } : {}),
      ...(filterId !== undefined ? { id: filterId } : {}),
    }
    mountedOptionsRef.current = latestOptionsRef.current
    const handle = mountGlassLens(hostElement, initial)
    handleRef.current = handle
    return () => {
      handle.dispose()
      if (handleRef.current === handle) {
        handleRef.current = null
        mountedOptionsRef.current = null
      }
    }
  }, [hostElement, lensDisabled, sliceMaps, renderer, mapUrls, baker, filterId])

  useEffect(() => {
    if (!handleRef.current || mountedOptionsRef.current === lensOptions) return
    mountedOptionsRef.current = lensOptions
    handleRef.current.update(lensOptions)
  }, [lensOptions])

  const mergedStyle = useMemo<CSSProperties | undefined>(() => {
    const autoRadius = formatRadiusStyle(radius, ellipse)
    if (!autoRadius || style?.borderRadius !== undefined) return style
    return { borderRadius: autoRadius, ...style }
  }, [radius, ellipse, style])

  const setRef = useCallback(
    (node: HTMLElement | null) => {
      setHostElement(node)
      assignRef(forwardedRef, node)
    },
    [forwardedRef],
  )

  return createElement(
    tag,
    {
      ...rest,
      ref: setRef,
      style: mergedStyle,
    },
    children,
  )
})

GlassInner.displayName = 'Glass'

export const Glass = GlassInner as <T extends GlassElementTag = 'div'>(
  props: GlassProps<T>,
) => ReactElement | null
