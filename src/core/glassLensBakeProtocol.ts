import type { GlassLensBakedImages, GlassLensSafariBakedImages } from './glassLensBake.js'
import type { GlassLensFieldInput } from './glassLensField.js'

export type GlassLensBakeRequest =
  | {
      type: 'bake'
      key: number
      input: GlassLensFieldInput
      slice?: boolean
    }
  | {
      type: 'bake-safari'
      key: number
      input: GlassLensFieldInput
    }

export type GlassLensBakeResponse =
  | { type: 'ready' }
  | { type: 'baked'; key: number; images: GlassLensBakedImages }
  | { type: 'baked-safari'; key: number; images: GlassLensSafariBakedImages }
  | { type: 'error'; key: number; message: string }
