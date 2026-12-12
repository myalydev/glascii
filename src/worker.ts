// This entrypoint must compile with lib.webworker and no ambient DOM types.
export { serveGlassLensBakes, type GlassLensBakeServiceScope } from './core/glassLensBake.js'
export type { GlassLensBakeRequest, GlassLensBakeResponse } from './core/glassLensBakeProtocol.js'
