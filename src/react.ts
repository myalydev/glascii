'use client'

import {
  createElement,
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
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

// A wrapper can forward an optional prop directly. Passing undefined resets the
// previous value, even for consumers using exactOptionalPropertyTypes.
type ForwardedProps<T> = { [K in keyof T]: T[K] | undefined }

export interface GlassOwnProps extends ForwardedProps<Omit<MountGlassLensOptions, 'id'>> {
  /** Custom SVG `<filter>` ID prefix (keeps the standard HTML `id` prop on the host element). */
  readonly filterId?: string | undefined
  /** Disable optical lens mounting while keeping native HTML `disabled` available on form controls like `<button>`. */
  readonly lensDisabled?: boolean | undefined
}

export type GlassProps<T extends GlassElementTag = 'div'> = GlassOwnProps & {
  /** Underlying HTML element tag (defaults to `'div'`). */
  readonly as?: T
  readonly ref?: Ref<HTMLElementTagNameMap[T]> | undefined
} & Omit<ComponentPropsWithoutRef<T>, keyof GlassOwnProps | 'as' | 'ref'>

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
    displacementStrips,
    opaqueBackdrop,
    preserveGradients,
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
    onBakeError,
    lazy,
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
  // React provides a full set of values each render. Include undefined so removing
  // a prop resets it while imperative handle.update() remains a partial merge.
  const lensOptions = useMemo<MountGlassLensOptions>(
    () => ({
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
      displacementStrips,
      opaqueBackdrop,
      preserveGradients,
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
      id: filterId,
      baker,
      onBakeError,
      lazy,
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
      displacementStrips,
      opaqueBackdrop,
      preserveGradients,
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
      onBakeError,
      lazy,
    ],
  )

  useEffect(() => {
    if (!hostElement || lensDisabled) return
    return () => {
      handleRef.current?.dispose()
      handleRef.current = null
    }
  }, [hostElement, lensDisabled])

  // biome-ignore lint/correctness/useExhaustiveDependencies: React can change paint or corner radii without a resize.
  useEffect(() => {
    if (!hostElement || lensDisabled) return
    if (handleRef.current) handleRef.current.update(lensOptions)
    else handleRef.current = mountGlassLens(hostElement, lensOptions)
  }, [
    hostElement,
    lensDisabled,
    lensOptions,
    rest.className,
    style?.background,
    style?.backgroundColor,
    style?.backgroundImage,
    style?.borderRadius,
    style?.borderTopLeftRadius,
    style?.borderTopRightRadius,
    style?.borderBottomLeftRadius,
    style?.borderBottomRightRadius,
    style?.borderStartStartRadius,
    style?.borderStartEndRadius,
    style?.borderEndStartRadius,
    style?.borderEndEndRadius,
  ])

  const mergedStyle = useMemo<CSSProperties | undefined>(() => {
    const autoRadius = formatRadiusStyle(radius, ellipse)
    if (!autoRadius || style?.borderRadius !== undefined) return style
    return { borderRadius: autoRadius, ...style }
  }, [radius, ellipse, style])

  const setRef = useCallback(
    (node: HTMLElement | null) => {
      setHostElement(node)
      if (typeof forwardedRef === 'function') {
        // ForwardedRef types the result as void, but React 19 refs can return cleanup.
        const cleanup: unknown = forwardedRef(node)
        if (typeof cleanup === 'function') {
          return () => {
            setHostElement(null)
            cleanup()
          }
        }
      } else if (forwardedRef) {
        forwardedRef.current = node
      }
      return undefined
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
    // Reconcile text as a node. React's direct textContent writes would also
    // remove the inline renderer's sibling SVG layer when a label changes.
    (backdrop || backdropScene || renderer === 'backdrop') &&
      (typeof children === 'string' || typeof children === 'number' || typeof children === 'bigint')
      ? createElement(Fragment, null, children)
      : children,
  )
})

GlassInner.displayName = 'Glass'

export const Glass = GlassInner as <T extends GlassElementTag = 'div'>(
  props: GlassProps<T>,
) => ReactElement | null
