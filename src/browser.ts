// Keep the worker consumer independent of the eager core re-exports.
export * from './mount.js'
export {
  createGlassLensBaker,
  type GlassLensBaker,
  type GlassLensBakeWorkerLike,
} from './core/glassLensBakeQueue.js'
