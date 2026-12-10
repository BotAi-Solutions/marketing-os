// Bundles the remote face (src/vercel.ts and its dependencies) into one ESM file, dist/vercel.mjs, that api/mcp.js serves on Vercel.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const result = await build({
  entryPoints: [path.join(root, 'src/vercel.ts')],
  outfile: path.join(root, 'dist/vercel.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  sourcemap: true,
  metafile: true,
  // Some dependencies still call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: 'warning',
})

const bytes = Object.values(result.metafile.outputs).reduce((sum, o) => sum + o.bytes, 0)
console.log(`built dist/vercel.mjs (${(bytes / 1024).toFixed(0)} KiB with source map)`)
