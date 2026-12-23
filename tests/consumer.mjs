import { deepStrictEqual, ok } from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'glascii-check-'))
try {
  const dest = join(dir, 'node_modules', 'glascii')
  mkdirSync(dest, { recursive: true })
  const archive = join(dir, 'glascii.tgz')
  execFileSync('bun', ['pm', 'pack', '--filename', archive])
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', dest])
  const skills = join(dest, 'skills')
  deepStrictEqual(readdirSync(skills), ['glascii'])
  for (const file of [
    'SKILL.md',
    'references/components.md',
    'references/options.md',
    'references/tuning.md',
    'assets/tuner.mjs',
    'assets/range.mjs',
    'scripts/session.mjs',
  ]) {
    const relativePath = join('skills', 'glascii', file)
    deepStrictEqual(readFileSync(join(dest, relativePath)), readFileSync(relativePath))
  }

  const dist = join(dest, 'dist')
  const maps = readdirSync(dist, { recursive: true }).filter((name) => name.endsWith('.map'))
  ok(
    maps.some((name) => name.endsWith('.js.map')),
    'Missing JavaScript source maps',
  )
  ok(
    maps.some((name) => name.endsWith('.d.ts.map')),
    'Missing declaration maps',
  )
  for (const name of maps) {
    const file = join(dist, name)
    const map = JSON.parse(readFileSync(file, 'utf8'))
    ok(map.sources.length, `No sources for ${name}`)
    for (const source of map.sources) {
      const path = resolve(dirname(file), map.sourceRoot ?? '', source)
      const local = relative(dest, path)
      ok(local.startsWith(`src${sep}`), `Unexpected source for ${name}: ${local}`)
      deepStrictEqual(readFileSync(path), readFileSync(local), `Stale source for ${name}`)
    }
  }
  writeFileSync(join(dir, 'package.json'), '{"type":"module","private":true}')
  const cases = [
    [
      'worker',
      'es2022,webworker',
      "import {serveGlassLensBakes} from 'glascii/worker'; serveGlassLensBakes(self)",
    ],
    [
      'dom',
      'es2022,dom,dom.iterable',
      `import {mountGlassLens,createGlassLensBaker} from 'glascii/mount'
       import {resolveGlassParams,normalizeGlassParams,type MountGlassLensOptions} from 'glascii/core'
       const opt: MountGlassLensOptions = {depth: 20, sliceMaps: true, displacementStrips: true, opaqueBackdrop: href => href.endsWith('.jpg')}
       opt.depth = 40
       resolveGlassParams(opt)
       normalizeGlassParams(opt)
       const reset: MountGlassLensOptions = {depth: undefined, preserveGradients: undefined}
       resolveGlassParams(reset)
       const handle = mountGlassLens(document.body,{...opt,lazy:true,preserveGradients:undefined,baker:createGlassLensBaker({workerFactory:()=>new Worker('worker.js')})})
       handle.update({depth: undefined, preserveGradients: undefined})
       handle.dispose()`,
    ],
    [
      'params',
      'es2022',
      "import {normalizeGlassParams} from 'glascii/params'; normalizeGlassParams({})",
    ],
    [
      'react',
      'es2022,dom,dom.iterable',
      `import {Glass, type GlassProps} from 'glascii/react'
       import {mountGlassLens} from 'glascii/mount'
       import {createRef} from 'react'
       const ref = createRef<HTMLButtonElement>()
       function save(backdrop?: HTMLImageElement, depth?: number, loading?: boolean, preserveGradients?: boolean) {
         const handle = mountGlassLens(document.body, {backdrop, preserveGradients})
         handle.update({preserveGradients: undefined, tint: undefined, frost: undefined})
         handle.dispose()
         const props: GlassProps<'button'> = {as: 'button', ref, backdrop, depth, preserveGradients, lensDisabled: loading}
         return <Glass {...props} displacementStrips opaqueBackdrop={undefined} aria-busy={loading} onClick={e => e.currentTarget.form?.reset()} />
       }
       // @ts-expect-error An anchor ref cannot be used for a button.
       const wrongRef = <Glass as="button" ref={createRef<HTMLAnchorElement>()} />
       // @ts-expect-error Buttons do not support anchor-only properties.
       const wrongLink = <Glass as="button" href="/" />`,
    ],
  ]
  for (const [name, lib, source] of cases) {
    if (name === 'react') {
      // Keep the preceding worker and DOM fixtures independent of the optional React peer.
      const types = join(dir, 'node_modules', '@types')
      mkdirSync(types)
      symlinkSync(resolve('node_modules/@types/react'), join(types, 'react'), 'junction')
    }
    const file = name === 'react' ? 'react.tsx' : `${name}.ts`
    writeFileSync(join(dir, file), source)
    execFileSync(
      resolve('node_modules/.bin/tsc'),
      [
        '--noEmit',
        '--strict',
        '--exactOptionalPropertyTypes',
        '--jsx',
        'react-jsx',
        '--target',
        'es2022',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        '--lib',
        lib,
        file,
      ],
      { cwd: dir, stdio: 'inherit' },
    )
  }
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "await Promise.all(['core','params','worker','mount'].map(name=>import('glascii/'+name)))",
    ],
    { cwd: dir, stdio: 'inherit' },
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
