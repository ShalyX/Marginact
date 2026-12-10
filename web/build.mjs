import { cp, mkdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

for (const file of ['rpc.js', 'studio.js', 'actions.js']) {
  const result = spawnSync(process.execPath, ['--check', fileURLToPath(new URL('src/' + file, import.meta.url))], { stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const root = new URL('./', import.meta.url)
const output = new URL('dist/', root)
await mkdir(output, { recursive: true })
for (const name of ['index.html', 'proof', 'assets', 'src']) {
  await cp(new URL(name, root), new URL(name, output), { recursive: true })
}
console.log('Production files written to dist/')
