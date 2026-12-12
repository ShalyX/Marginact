import { cp, mkdir, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { 'onyx-rpc': { type: 'string' } } })
const rpcOrigin = values['onyx-rpc']
if (rpcOrigin !== undefined) {
  const url = new URL(rpcOrigin)
  if (url.protocol !== 'https:' || url.origin !== rpcOrigin) {
    throw new Error('--onyx-rpc must be an HTTPS origin without a path or credentials')
  }
}

for (const file of ['rpc-origin.js', 'rpc.js', 'grant.js', 'studio.js', 'actions.js']) {
  const result = spawnSync(process.execPath, ['--check', fileURLToPath(new URL('src/' + file, import.meta.url))], { stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const root = new URL('./', import.meta.url)
const output = new URL('dist/', root)
await mkdir(output, { recursive: true })
for (const name of ['index.html', 'proof', 'pilot', 'assets', 'src']) {
  await cp(new URL(name, root), new URL(name, output), { recursive: true })
}
if (rpcOrigin !== undefined) {
  await writeFile(new URL('src/rpc-origin.js', output), 'export const rpcOrigin = ' + JSON.stringify(rpcOrigin) + '\n')
}
const adapterOutput = new URL('pilot/adapter/', output)
await mkdir(adapterOutput, { recursive: true })
for (const name of ['parameter.gno', 'gnomod.toml', 'README.md']) {
  await cp(new URL('../examples/one-parameter/' + name, root), new URL(name, adapterOutput))
}
console.log('Production files written to dist/')
