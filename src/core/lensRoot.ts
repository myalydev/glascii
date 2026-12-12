/** CSS rules and SVG fragment references are local to a document or shadow tree. */
export function lensRoot(element: HTMLElement): Document | ShadowRoot {
  const root = element.getRootNode?.()
  return root?.nodeType === 11 && 'host' in root ? (root as ShadowRoot) : element.ownerDocument
}
