// Zero-child-DOM Safari/WebKit & Gecko overlay host:
// - frost === 0 (crystal): host backdrop-filter:none, ::before owns masked curved bevel backdrop-filter
//   + subtle meniscus/dispersion, ::after owns plus-lighter specular rim.
// - frost > 0 (dual-sibling): host backdrop-filter:none (avoids Backdrop Root), ::before (z-index:-2)
//   owns unmasked interior frost, ::after (z-index:-1) owns masked curved bevel backdrop-filter + rim.
// All properties emit literal values via replaceSync() + adoptedStyleSheets reassignment for iOS WebKit reliability.

import type { GlassParams } from '../params.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensFilterInput } from './glassLensFilterHost.js'
import { glassLensLightTravel, type GlassLensOrientation } from './glassLensGeometry.js'
import {
  acquireGlassLensMap,
  resolveSupportedGlassCornerShape,
  type GlassLensMapLease,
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

const rules = new Map<string, SharedRule>()
const ruleList: SharedRule[] = []
let adoptedSheet: CSSStyleSheet | null = null
let attachedHosts = 0
let nextRule = 1
let nextSlot = 1

function ensureAdoptedSheet(): CSSStyleSheet | null {
  if (typeof CSSStyleSheet !== 'function' || typeof CSSStyleSheet.prototype.replaceSync !== 'function') return null
  if (!('adoptedStyleSheets' in document)) return null
  try {
    if (!adoptedSheet) {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(BASE_CSS)
      adoptedSheet = sheet
    }
    return adoptedSheet
  } catch {
    adoptedSheet = null
    return null
  }
}

function allRuleCss(): string {
  let text = BASE_CSS
  for (const entry of ruleList) text += entry.css
  return text
}

function syncStyle(): void {
  if (typeof document === 'undefined') return
  if (ruleList.length === 0 && attachedHosts === 0) {
    if (adoptedSheet) {
      const staleSheet = adoptedSheet
      adoptedSheet = null
      try {
        if ('adoptedStyleSheets' in document && document.adoptedStyleSheets) {
          document.adoptedStyleSheets = Array.from(document.adoptedStyleSheets).filter((sheet) => sheet !== staleSheet)
        }
      } catch {
        // Ignore read-only adoptedStyleSheets mocks during teardown.
      }
    }
    const existing = document.getElementById(STYLE_ID)
    if (existing instanceof HTMLStyleElement) existing.remove()
    return
  }
  const css = allRuleCss()
  // Use replaceSync + array re-assignment so WebKit always invalidates adopted rules (insertRule can stall).
  const adopted = ensureAdoptedSheet()
  if (adopted) {
    adopted.replaceSync(css)
    const current = Array.from(document.adoptedStyleSheets)
    document.adoptedStyleSheets = current.includes(adopted) ? [...current] : [...current, adopted]
    return
  }
  const existing = document.getElementById(STYLE_ID)
  const style = existing instanceof HTMLStyleElement ? existing : document.createElement('style')
  if (!style.isConnected) {
    style.id = STYLE_ID
    style.setAttribute('data-glascii-internal', 'true')
    ;(document.head ?? document.body ?? document.documentElement).appendChild(style)
  }
  style.textContent = css
}

function acquireRule(
  kind: RuleKind,
  l: string | null,
  m: string | null,
  b: string | null,
  bf: string | null,
  bbf: string | null,
): SharedRule {
  const key = `${kind}\0${l ?? ''}\0${m ?? ''}\0${b ?? ''}\0${bf ?? ''}\0${bbf ?? ''}`
  let entry = rules.get(key)
  if (!entry) {
    const id = `glascii-s-${nextRule++}`
    const parts: string[] = []
    if (kind === 'dual') {
      if (bf && bf !== 'none') {
        parts.push(`[${SAFARI_ID_ATTR}="${id}"]::before{-webkit-backdrop-filter:${bf};backdrop-filter:${bf}}`)
      }
      const afterDecls: string[] = []
      if (bbf && bbf !== 'none') {
        afterDecls.push(`-webkit-backdrop-filter:${bbf}`, `backdrop-filter:${bbf}`)
      }
      if (m) {
        afterDecls.push(
          `-webkit-mask-image:url("${m}")`,
          '-webkit-mask-size:100% 100%',
          `mask-image:url("${m}")`,
          'mask-size:100% 100%',
        )
      }
      if (l && b) afterDecls.push(`background-image:url("${l}"),url("${b}")`)
      else if (l) afterDecls.push(`background-image:url("${l}")`)
      else if (b) afterDecls.push(`background-image:url("${b}")`)
      if (afterDecls.length > 0) parts.push(`[${SAFARI_ID_ATTR}="${id}"]::after{${afterDecls.join(';')}}`)
    } else if (kind === 'crystal') {
      const beforeDecls: string[] = []
      if (bbf && bbf !== 'none') {
        beforeDecls.push(`-webkit-backdrop-filter:${bbf}`, `backdrop-filter:${bbf}`)
      }
      if (m) {
        beforeDecls.push(
          `-webkit-mask-image:url("${m}")`,
          '-webkit-mask-size:100% 100%',
          `mask-image:url("${m}")`,
          'mask-size:100% 100%',
        )
      }
      if (b) beforeDecls.push(`background-image:url("${b}")`)
      if (beforeDecls.length > 0) parts.push(`[${SAFARI_ID_ATTR}="${id}"]::before{${beforeDecls.join(';')}}`)
      if (l) parts.push(`[${SAFARI_ID_ATTR}="${id}"]::after{background-image:url("${l}")}`)
    } else {
      if (b) parts.push(`[${SAFARI_ID_ATTR}="${id}"]::before{background-image:url("${b}")}`)
      if (l) parts.push(`[${SAFARI_ID_ATTR}="${id}"]::after{background-image:url("${l}")}`)
    }
    entry = { key, id, css: parts.join(''), refs: 0 }
    rules.set(key, entry)
  }
  entry.refs += 1
  if (entry.refs === 1) {
    ruleList.push(entry)
    syncStyle()
  }
  return entry
}

function releaseRule(entry: SharedRule | null): void {
  if (!entry) return
  entry.refs -= 1
  if (entry.refs > 0) return
  rules.delete(entry.key)
  const index = ruleList.indexOf(entry)
  if (index >= 0) ruleList.splice(index, 1)
  syncStyle()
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
  private leases: GlassLensMapLease[] = []
  private pending = new Set<GlassLensMapLease[]>()
  private readonly slot: string
  private rule: SharedRule | null = null
  private mapUrlsState: { l: string | null; m: string | null; b: string | null } = { l: null, m: null, b: null }
  private backdropCss: string | null = null
  private bevelBackdropCss: string | null = null
  private hasBevelMask = false
  private hasBevelBg = false
  private hasLight = false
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
    this.releasePending()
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
    const kind = this.options.mapUrls
    const lightLease = images.light ? acquireGlassLensMap(images.light, kind) : null
    const maskLease = images.bevelMask ? acquireGlassLensMap(images.bevelMask, kind) : null
    const bgLease = images.bevelBg ? acquireGlassLensMap(images.bevelBg, kind) : null
    const fresh: GlassLensMapLease[] = []
    if (lightLease) fresh.push(lightLease)
    if (maskLease) fresh.push(maskLease)
    if (bgLease) fresh.push(bgLease)
    this.pending.add(fresh)
    let l: string | null
    let m: string | null
    let b: string | null
    try {
      ;[l, m, b] = await Promise.all([
        lightLease ? lightLease.url : null,
        maskLease ? maskLease.url : null,
        bgLease ? bgLease.url : null,
      ])
    } catch (error) {
      for (const lease of fresh) lease.release()
      if (this.disposed || gen !== this.gen) return false
      throw error
    } finally {
      this.pending.delete(fresh)
    }
    if (this.disposed || gen !== this.gen) {
      for (const lease of fresh) lease.release()
      return false
    }
    const staleLeases = this.leases
    this.mapUrlsState = { l, m, b }
    this.hasBevelMask = Boolean(m)
    this.hasBevelBg = Boolean(b)
    this.hasLight = Boolean(l)
    this.leases = fresh
    if (this.host) {
      this.refreshRule()
      this.syncHost(this.host)
    } else {
      this.ruleDirty = true
    }
    for (const lease of staleLeases) lease.release()
    return true
  }

  private resolveRuleKind(): RuleKind {
    if (this.host?.mode !== 'full') return 'flat'
    const hasBevelFilter = this.hasBevelMask && this.bevelBackdropCss !== null && this.bevelBackdropCss !== 'none'
    if (!hasBevelFilter) return 'flat'
    const hasInteriorFrost = this.backdropCss !== null && this.backdropCss !== 'none'
    return hasInteriorFrost ? 'dual' : 'crystal'
  }

  private refreshRule(): void {
    this.ruleDirty = false
    const { l, m, b } = this.mapUrlsState
    const kind = this.resolveRuleKind()
    const bf = this.backdropCss
    const bbf = this.bevelBackdropCss
    const needsRule =
      kind === 'dual'
        ? true
        : kind === 'crystal'
          ? Boolean(l || m || b || (bbf && bbf !== 'none'))
          : Boolean(l || b)
    const nextRule = needsRule ? acquireRule(kind, l, m, b, bf, bbf) : null
    const staleRule = this.rule
    this.rule = nextRule
    releaseRule(staleRule)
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
      attachedHosts += 1
      if (attachedHosts === 1 && ruleList.length === 0) syncStyle()
      const prevInlineBoxShadow = element.style.getPropertyValue('box-shadow')
      const prevInlineBoxShadowPriority = element.style.getPropertyPriority('box-shadow')
      const computedShadow = computed?.boxShadow?.trim() ?? ''
      host = {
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
            ? (this.hasBevelMask || this.hasBevelBg ? (this.hasLight ? 'full' : 'bevel') : (this.hasLight ? 'rim' : null))
            : (this.hasLight ? 'rim' : null)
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
    attachedHosts = Math.max(0, attachedHosts - 1)
    if (attachedHosts === 0 && ruleList.length === 0) syncStyle()
  }

  cancelPendingUpdate(): void {
    this.gen += 1
    this.options.baker.cancel(this.slot)
    this.releasePending()
  }

  private releasePending(): void {
    for (const leases of this.pending) {
      for (const lease of leases) lease.release()
    }
    this.pending.clear()
  }

  dispose(): void {
    if (this.disposed) return
    this.cancelPendingUpdate()
    this.disposed = true
    this.detach()
    releaseRule(this.rule)
    this.rule = null
    for (const lease of this.leases) lease.release()
    this.leases = []
  }
}
