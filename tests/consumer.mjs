import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'glascii-check-'))
try {
  const dest = join(dir, 'node_modules', 'glascii')
  mkdirSync(dest, { recursive: true })
  const archive = join(dir, 'glascii.tgz')
  execFileSync('bun', ['pm', 'pack', '--filename', archive])
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', dest])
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
      "import {mountGlassLens,createGlassLensBaker} from 'glascii/mount'; mountGlassLens(document.body,{lazy:true,baker:createGlassLensBaker({workerFactory:()=>new Worker('worker.js')})}).dispose()",
    ],
    [
      'params',
      'es2022',
      "import {normalizeGlassParams} from 'glascii/params'; normalizeGlassParams({})",
    ],
  ]
  for (const [name, lib, source] of cases) {
    writeFileSync(join(dir, `${name}.ts`), source)
    execFileSync(
      resolve('node_modules/.bin/tsc'),
      [
        '--noEmit',
        '--strict',
        '--target',
        'es2022',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        '--lib',
        lib,
        `${name}.ts`,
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
