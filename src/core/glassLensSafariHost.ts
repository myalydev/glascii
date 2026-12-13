// Zero-child-DOM Safari/WebKit & Gecko overlay host:
// - frost === 0 (crystal): host backdrop-filter:none, ::before owns masked curved bevel backdrop-filter
//   + subtle meniscus/dispersion, ::after owns plus-lighter specular rim.
// - frost > 0 (dual-sibling): host backdrop-filter:none (avoids Backdrop Root), ::before (z-index:-2)
//   owns unmasked interior frost, ::after (z-index:-1) owns masked curved bevel backdrop-filter + rim.
// All properties emit literal values via replaceSync() + adoptedStyleSheets reassignment for iOS WebKit reliability.

import { lensRoot, nextResourceId } from './lensRoot.js'
import type { GlassParams } from '../params.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensFilterInput } from './glassLensFilterHost.js'
import { glassLensLightTravel, type GlassLensOrientation } from './glassLensGeometry.js'
import {
  LensMapSet,
  resolveSupportedGlassCornerShape,
  type GlassLensMapUrls,
} from './glassLensMapCache.js'
import { glassLensSafariBackdrop, glassLensSafariBevelBackdrop } from './glassLensSvg.js'

const STYLE_ID = 'glascii-lens-safari-css'
const SAFARI_HOST_ATTR = 'data-glascii-safari-host'
const SAFARI_MODE_ATTR = 'data-glascii-safari'
const SAFARI_ID_ATTR = 'data-glascii-safari-id'

type GlassLensSafariMode = 'full' | 'rim' | 'css'
type RuleKind = 'crystal' | 'dual' | 'flat'

const PSEUDO_BOX =
  'content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;pointer-events:none;background-size:100% 100%;background-repeat:no-repeat;background-position:0 0;'
// Zero-specificity :where() defaults establish stacking context + non-transparent backdrop
// on WebKit without ever overriding author CSS (even if stylesheets load after attach()).
const BASE_CSS =
  `:where([${SAFARI_HOST_ATTR}="1"]){position:relative;z-index:0;background-color:rgba(255,255,255,0.01)}` +
  `:where([${SAFARI_HOST_ATTR}="css"]){background-color:rgba(255,255,255,0.01)}` +
  `:is([${SAFARI_MODE_ATTR}="full"],[${SAFARI_MODE_ATTR}="bevel"],[${SAFARI_MODE_ATTR}="dual"])::before{${PSEUDO_BOX}}` +
  `[${SAFARI_MODE_ATTR}="dual"]::before{z-index:-2;background-color:rgba(255,255,255,0.004)}` +
  `:is([${SAFARI_MODE_ATTR}="full"],[${SAFARI_MODE_ATTR}="rim"],[${SAFARI_MODE_ATTR}="dual"])::after{${PSEUDO_BOX}}` +
  `:is([${SAFARI_MODE_ATTR}="full"],[${SAFARI_MODE_ATTR}="rim"])::after{mix-blend-mode:screen;mix-blend-mode:plus-lighter}`

interface SharedRule {
  readonly key: string
  readonly id: string
  readonly css: string
  refs: number
}

interface OverlayStyles {
  root: Document | ShadowRoot
  rules: Map<string, SharedRule>
  hosts: number
  sheet?: CSSStyleSheet
  style?: HTMLStyleElement
}

const scopes = new WeakMap<Document | ShadowRoot, OverlayStyles>()
let nextSlot = 1

function attachStyles(element: HTMLElement): OverlayStyles {
  const root = lensRoot(element)
  let scope = scopes.get(root)
  if (!scope) {
    scope = { root, rules: new Map(), hosts: 0 }
    scopes.set(root, scope)
  }
  if (++scope.hosts === 1) syncStyle(scope)
  return scope
}

function syncStyle(scope: OverlayStyles): void {
  const { root, sheet, rules } = scope
  if (!scope.hosts) {
    scopes.delete(root)
    scope.style?.remove()
    if (sheet) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet)
    return
  }
  const doc = 'host' in root ? root.ownerDocument : root
  let css = BASE_CSS
  for (const entry of rules.values()) css += entry.css
  // Stylesheets must be constructed in the document that adopts them.
  const Sheet = doc.defaultView?.CSSStyleSheet
  if (!scope.style && Sheet?.prototype.replaceSync && 'adoptedStyleSheets' in root) {
    try {
      const active = sheet ?? new Sheet()
      active.replaceSync(css)
      // Reassign the array so WebKit invalidates backdrop filters reliably.
      const current = Array.from(root.adoptedStyleSheets)
      if (!current.includes(active)) current.push(active)
      root.adoptedStyleSheets = current
      scope.sheet = active
      return
    } catch {
      // A restricted or partially implemented stylesheet API can still use a style element.
    }
  }
  if (!doc.createElement) return
  const style = scope.style ?? doc.createElement('style')
  if (!scope.style) {
    scope.style = style
    style.id = STYLE_ID
    style.setAttribute('data-glascii-internal', 'true')
    const container = 'host' in root ? root : root.head ?? root.body ?? root.documentElement
    container.appendChild(style)
  }
  style.textContent = css
}

function backdrop(value: string | null): string {
  return value && value !== 'none' ? `-webkit-backdrop-filter:${value};backdrop-filter:${value};` : ''
}

function acquireRule(
  scope: OverlayStyles,
  kind: RuleKind,
  light: string | null,
  mask: string | null,
  bevel: string | null,
  frost: string | null,
  edge: string | null,
): SharedRule {
  const key = [kind, light, mask, bevel, frost, edge].join('\0')
  let entry = scope.rules.get(key)
  if (!entry) {
    const id = `glascii-s-${nextResourceId()}`
    const selector = `[${SAFARI_ID_ATTR}="${id}"]`
    const rim = light ? `url("${light}")` : ''
    const bg = bevel ? `url("${bevel}")` : ''
    const images = kind === 'dual' && rim ? (bg ? `${rim},${bg}` : rim) : bg
    const layer = backdrop(edge) +
      (mask ? `-webkit-mask-image:url("${mask}");-webkit-mask-size:100% 100%;mask-image:url("${mask}");mask-size:100% 100%;` : '') +
      (images ? `background-image:${images}` : '')
    const before = kind === 'dual' ? backdrop(frost) : layer
    const after = kind === 'dual' ? layer : rim && `background-image:${rim}`
    const css = (before ? `${selector}::before{${before}}` : '') +
      (after ? `${selector}::after{${after}}` : '')
    entry = { key, id, css, refs: 0 }
    scope.rules.set(key, entry)
  }
  entry.refs++
  return entry
}

function releaseRule(scope: OverlayStyles, entry: SharedRule | null): boolean {
  return !!entry && --entry.refs === 0 && scope.rules.delete(entry.key)
}

function pseudoFree(el: HTMLElement, view: Window, pseudo: '::before' | '::after'): boolean {
  const content = view.getComputedStyle(el, pseudo).content
  return !content || content === 'none' || content === 'normal'
}

function rimBoxShadow(lens: Pick<GlassParams, 'lightAngle' | 'lightIntensity'>, orientation?: GlassLensOrientation): string | null {
  const key = Math.min(1, 0.6 * lens.lightIntensity)
  if (!(key > 0.5 / 255)) return null
  const travel = glassLensLightTravel(lens.lightAngle, orientation)
  const r = (v: number) => Number(v.toFixed(3)) || 0
  const x = r(Math.cos(travel))
  const y = r(Math.sin(travel))
  return `inset ${x}px ${y}px 0.6px 0 rgb(255 255 255/${r(key)}),inset ${r(-x)}px ${r(-y)}px 0.6px 0 rgb(255 255 255/${r(key * 0.6)})`
}

export interface GlassLensSafariOptions {
  baker: GlassLensBaker
  mapUrls: GlassLensMapUrls
}

interface HostRestore {
  readonly scope: OverlayStyles
  readonly element: HTMLElement
  readonly mode: GlassLensSafariMode
  readonly saved: readonly [prop: string, value: string, priority: string][]
  boxShadowSaved: boolean
  readonly prevInlineBoxShadow: string
  readonly prevInlineBoxShadowPriority: string
  readonly baseBoxShadow: string
  appliedRuleId: string | null
  appliedMode: string | null
  appliedBackdrop: string | null
  appliedBoxShadow: string | null
}

function restoreProp(el: HTMLElement, prop: string, value: string, priority: string): void {
  if (value) el.style.setProperty(prop, value, priority)
  else el.style.removeProperty(prop)
}

export class GlassLensSafariOverlay {
  readonly id: string
  private readonly options: GlassLensSafariOptions
  private gen = 0
  private readonly maps = new LensMapSet()
  private readonly slot: string
  private rule: SharedRule | null = null
  private mapUrlsState: { l: string | null; m: string | null; b: string | null } = { l: null, m: null, b: null }
  private backdropCss: string | null = null
  private bevelBackdropCss: string | null = null
  private ruleDirty = false
  private host: HostRestore | null = null
  private disposed = false

  constructor(id: string, options: GlassLensSafariOptions) {
    this.id = id
    this.options = options
    this.slot = `safari/${id}/${nextSlot++}`
  }

  async update(input: GlassLensFilterInput): Promise<boolean> {
    if (this.disposed) return false
    const gen = ++this.gen
    this.maps.cancel()
    if (this.host?.mode === 'css') {
      // attach() has already installed the CSS-only treatment.
      this.options.baker.cancel(this.slot)
      return true
    }
    // Omit innerShadows so Safari/Gecko keep native CSS box-shadow parity across full/rim/css modes.
    const cornerShape = resolveSupportedGlassCornerShape(input.cornerShape)
    const images = await this.options.baker.bakeSafari(this.slot, {
      width: input.width,
      height: input.height,
      corners: input.corners,
      ...(cornerShape ? { cornerShape } : {}),
      ...(input.ellipse ? { ellipse: true } : {}),
      ...(input.orientation ? { orientation: input.orientation } : {}),
      params: input.lens,
      density: input.density,
    })
    if (!images || this.disposed || gen !== this.gen) return false
    return this.maps.replace(
      this.options.mapUrls,
      [images.light, images.bevelMask, images.bevelBg],
      ([l, m, b]) => {
        this.mapUrlsState = { l, m, b }
        if (this.host) {
          this.refreshRule()
          this.syncHost(this.host)
        } else {
          this.ruleDirty = true
        }
      },
    )
  }

  private resolveRuleKind(): RuleKind {
    if (this.host?.mode !== 'full') return 'flat'
    const hasBevelFilter = this.mapUrlsState.m && this.bevelBackdropCss !== null && this.bevelBackdropCss !== 'none'
    if (!hasBevelFilter) return 'flat'
    const hasInteriorFrost = this.backdropCss !== null && this.backdropCss !== 'none'
    return hasInteriorFrost ? 'dual' : 'crystal'
  }

  private refreshRule(): void {
    this.ruleDirty = false
    if (!this.host) return
    const { scope, mode } = this.host
    const kind = this.resolveRuleKind()
    // CSS-only hosts own neither pseudo. Rim hosts only own ::after.
    const l = mode === 'css' ? null : this.mapUrlsState.l
    const b = mode === 'full' ? this.mapUrlsState.b : null
    const m = kind === 'flat' ? null : this.mapUrlsState.m
    const next = l || b || m ? acquireRule(
      scope, kind, l, m, b,
      kind === 'dual' ? this.backdropCss : null,
      kind === 'flat' ? null : this.bevelBackdropCss,
    ) : null
    const previous = this.rule
    this.rule = next
    const removed = releaseRule(scope, previous)
    // Commit both reference changes in one synchronous WebKit invalidation.
    if (removed || (next !== previous && next?.refs === 1)) syncStyle(scope)
  }

  attach(
    element: HTMLElement,
    lens: GlassParams,
    saturation = 1,
    orientation?: GlassLensOrientation,
  ): void {
    if (this.disposed) return
    if (this.host && this.host.element !== element) this.detach()
    let host = this.host
    if (!host) {
      const view = element.ownerDocument.defaultView
      const computed = view?.getComputedStyle(element)
      let mode: GlassLensSafariMode = 'css'
      const scrollable = computed !== undefined && (
        computed.overflowX === 'auto' || computed.overflowX === 'scroll' ||
        computed.overflowY === 'auto' || computed.overflowY === 'scroll'
      )
      const unanchorable = computed !== undefined && computed.position === 'static' &&
        (computed.display === 'inline' || computed.display.startsWith('table'))
      // Claim ::after (rim) and ::before (bevel/frost) only when free and host can anchor inset:0 pseudos.
      if (view && computed && !scrollable && !unanchorable && pseudoFree(element, view, '::after')) {
        mode = pseudoFree(element, view, '::before') ? 'full' : 'rim'
      }
      const saved: [string, string, string][] = [
        ['backdrop-filter', element.style.getPropertyValue('backdrop-filter'), element.style.getPropertyPriority('backdrop-filter')],
        ['-webkit-backdrop-filter', element.style.getPropertyValue('-webkit-backdrop-filter'), element.style.getPropertyPriority('-webkit-backdrop-filter')],
      ]
      element.setAttribute(SAFARI_HOST_ATTR, mode === 'css' ? 'css' : '1')
      const scope = attachStyles(element)
      const prevInlineBoxShadow = element.style.getPropertyValue('box-shadow')
      const prevInlineBoxShadowPriority = element.style.getPropertyPriority('box-shadow')
      const computedShadow = computed?.boxShadow?.trim() ?? ''
      host = {
        scope,
        element,
        mode,
        saved,
        boxShadowSaved: false,
        prevInlineBoxShadow,
        prevInlineBoxShadowPriority,
        baseBoxShadow: computedShadow && computedShadow !== 'none' ? computedShadow : prevInlineBoxShadow.trim(),
        appliedRuleId: null,
        appliedMode: null,
        appliedBackdrop: null,
        appliedBoxShadow: null,
      }
      this.host = host
      this.ruleDirty = true
    }
    const backdrop = glassLensSafariBackdrop(lens, saturation)
    const bevelBackdrop = glassLensSafariBevelBackdrop(lens, saturation)
    if (backdrop !== this.backdropCss || bevelBackdrop !== this.bevelBackdropCss || this.ruleDirty) {
      this.backdropCss = backdrop
      this.bevelBackdropCss = bevelBackdrop
      this.refreshRule()
    }
    if (host.mode === 'css') {
      const rim = rimBoxShadow(lens, orientation)
      if (rim) {
        const base = host.baseBoxShadow
        const nextShadow = base && base !== 'none' ? `${rim},${base}` : rim
        if (host.appliedBoxShadow !== nextShadow) {
          element.style.setProperty('box-shadow', nextShadow)
          host.appliedBoxShadow = nextShadow
        }
        host.boxShadowSaved = true
      } else if (host.boxShadowSaved) {
        restoreProp(element, 'box-shadow', host.prevInlineBoxShadow, host.prevInlineBoxShadowPriority)
        host.boxShadowSaved = false
        host.appliedBoxShadow = null
      }
    }
    this.syncHost(host)
  }

  private syncHost(host: HostRestore): void {
    const { element, mode } = host
    const kind = this.resolveRuleKind()
    // Keep host backdrop-filter:none in crystal & dual modes so host never creates a Backdrop Root.
    const hostBf = kind === 'flat' ? (this.backdropCss ?? 'none') : 'none'
    if (
      host.appliedBackdrop !== hostBf ||
      element.style.getPropertyValue('backdrop-filter') !== hostBf ||
      element.style.getPropertyValue('-webkit-backdrop-filter') !== hostBf
    ) {
      element.style.setProperty('-webkit-backdrop-filter', hostBf, 'important')
      element.style.setProperty('backdrop-filter', hostBf, 'important')
      host.appliedBackdrop = hostBf
    }
    if (!this.rule) {
      if (host.appliedMode !== null) {
        element.removeAttribute(SAFARI_MODE_ATTR)
        host.appliedMode = null
      }
      if (host.appliedRuleId !== null) {
        element.removeAttribute(SAFARI_ID_ATTR)
        host.appliedRuleId = null
      }
      return
    }
    if (host.appliedRuleId !== this.rule.id) {
      element.setAttribute(SAFARI_ID_ATTR, this.rule.id)
      host.appliedRuleId = this.rule.id
    }
    const activeMode =
      mode === 'css'
        ? null
        : kind === 'dual'
          ? 'dual'
          : mode === 'full'
            ? (this.mapUrlsState.m || this.mapUrlsState.b ? (this.mapUrlsState.l ? 'full' : 'bevel') : (this.mapUrlsState.l ? 'rim' : null))
            : (this.mapUrlsState.l ? 'rim' : null)
    if (host.appliedMode !== activeMode) {
      if (activeMode) element.setAttribute(SAFARI_MODE_ATTR, activeMode)
      else element.removeAttribute(SAFARI_MODE_ATTR)
      host.appliedMode = activeMode
    }
  }

  detach(): void {
    const host = this.host
    if (!host) return
    this.host = null
    const { element } = host
    element.removeAttribute(SAFARI_HOST_ATTR)
    element.removeAttribute(SAFARI_MODE_ATTR)
    element.removeAttribute(SAFARI_ID_ATTR)
    for (const [prop, value, priority] of host.saved) restoreProp(element, prop, value, priority)
    if (host.boxShadowSaved) restoreProp(element, 'box-shadow', host.prevInlineBoxShadow, host.prevInlineBoxShadowPriority)
    const { scope } = host
    scope.hosts--
    if (releaseRule(scope, this.rule) || !scope.hosts) syncStyle(scope)
    this.rule = null
  }

  cancelPendingUpdate(): void {
    this.gen += 1
    this.options.baker.cancel(this.slot)
    this.maps.cancel()
  }

  dispose(): void {
    if (this.disposed) return
    this.cancelPendingUpdate()
    this.disposed = true
    this.detach()
    this.maps.dispose()
  }
}
