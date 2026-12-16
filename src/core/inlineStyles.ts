interface Override {
  original: string
  originalPriority: string
  requested: string
  applied: string
  appliedPriority: string
}

/** Restore only declarations that still belong to this lens. */
export class InlineStyles {
  private readonly style: CSSStyleDeclaration
  private readonly overrides = new Map<string, Override>()

  constructor(style: CSSStyleDeclaration) {
    this.style = style
  }

  set(property: string, value: string, priority = ''): void {
    const current = this.style.getPropertyValue(property)
    const currentPriority = this.style.getPropertyPriority(property)
    let entry = this.overrides.get(property)
    if (!entry || current !== entry.applied || currentPriority !== entry.appliedPriority) {
      // An application write between two bakes becomes the new restoration point.
      entry = {
        original: current,
        originalPriority: currentPriority,
        requested: '',
        applied: '',
        appliedPriority: '',
      }
      this.overrides.set(property, entry)
    } else if (entry.requested === value && currentPriority === priority) {
      return
    }
    this.style.setProperty(property, value, priority)
    // CSSOM may normalize the value, e.g. by quoting an SVG fragment URL.
    entry.requested = value
    entry.applied = this.style.getPropertyValue(property)
    entry.appliedPriority = this.style.getPropertyPriority(property)
  }

  setBackdrop(value: string, priority = ''): void {
    this.set('-webkit-backdrop-filter', value, priority)
    this.set('backdrop-filter', value, priority)
  }

  restore(property: string): void {
    const entry = this.overrides.get(property)
    if (!entry) return
    this.overrides.delete(property)
    if (
      this.style.getPropertyValue(property) !== entry.applied ||
      this.style.getPropertyPriority(property) !== entry.appliedPriority
    ) {
      return
    }
    if (entry.original) this.style.setProperty(property, entry.original, entry.originalPriority)
    else this.style.removeProperty(property)
  }

  restoreAll(): void {
    for (const property of this.overrides.keys()) this.restore(property)
  }
}

export function isTransparentCssColor(value: string | null | undefined): boolean {
  if (!value) return true
  const trimmed = value.trim().toLowerCase()
  return (
    trimmed === '' ||
    trimmed === 'none' ||
    trimmed === 'transparent' ||
    trimmed === 'rgba(0, 0, 0, 0)' ||
    trimmed === 'rgb(0 0 0 / 0)'
  )
}
