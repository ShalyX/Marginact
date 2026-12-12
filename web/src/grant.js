import { blockTransactions, get, realm } from './rpc.js'

// Match InitialAuthorUnits, MaxCoAuthorsPerSpec and ProposerGrantBps in colophon.
const initialAuthorUnits = 100n
const maxCoAuthors = 8
const bpsScale = 10_000n
const proposerBps = 5_000n

async function coAuthorsAt(spec, version) {
  if (version === spec.version) {
    return new Map(spec.coAuthors.map(({ author, units }) => [author, BigInt(units)]))
  }
  if (version < 1 || version > spec.version || spec.revisions[version - 1]?.version !== version) {
    throw new Error('Grant revision is unavailable.')
  }
  const authors = new Map([[spec.author, initialAuthorUnits]])
  for (const revision of spec.revisions.slice(1, version)) {
    const pr = await get('GetPRJSON', revision.prId)
    if (pr.specId !== spec.id || pr.executedVersion !== revision.version || pr.author !== revision.author) {
      throw new Error('Grant provenance does not match the specification revision.')
    }
    const weight = BigInt(pr.proposerWeightUnits)
    if (weight <= 0n) continue
    if (authors.has(pr.author) || authors.size < maxCoAuthors) {
      authors.set(pr.author, (authors.get(pr.author) ?? 0n) + weight)
    }
  }
  return authors
}

export async function executedGrantSplit(pr, receipt) {
  const amount = BigInt(receipt.enacted.grantUgnot)
  if (amount === 0n) return null

  const spec = await get('GetSpecJSON', pr.specId)
  const version = Number(receipt.enacted.newVersion)
  const height = Number(receipt.height)
  const revision = spec.revisions.find(item => item.version === version)
  if (!revision || revision.prId !== pr.id || revision.blockHeight !== height || revision.author !== pr.author) {
    throw new Error('Grant receipt does not match an enacted revision.')
  }

  let order
  async function precededGrant(prId) {
    order ??= blockTransactions(height).then(records => records.flatMap(({ record }) => {
      const result = record.tx_result?.ResponseBase
      if (!result || result.Error) return []
      return (result.Events ?? []).filter(event => event.pkg_path === realm && event.type === 'PRExecuted')
        .map(event => Number(event.attrs.find(attr => attr.key === 'prID')?.value))
    }))
    const executions = await order
    const citedIndex = executions.indexOf(prId)
    const grantIndex = executions.indexOf(pr.id)
    if (citedIndex < 0 || grantIndex < 0) throw new Error('Same-block grant provenance is unavailable.')
    return citedIndex < grantIndex
  }

  const credits = new Map()
  const credit = (address, value) => {
    if (value > 0n) credits.set(address, (credits.get(address) ?? 0n) + value)
  }
  async function creditPool(poolSpec, poolVersion, pool) {
    if (pool <= 0n) return
    const authors = await coAuthorsAt(poolSpec, poolVersion)
    const units = [...authors.values()].reduce((sum, weight) => sum + weight, 0n)
    let distributed = 0n
    if (units > 0n) {
      for (const [author, weight] of authors) {
        const share = pool * weight / units
        credit(author, share)
        distributed += share
      }
    }
    credit(poolSpec.author, pool - distributed)
  }

  let remaining = amount
  for (const { citedSpecId, bps } of spec.citations) {
    const pool = amount * BigInt(bps) / bpsScale
    if (pool <= 0n) continue
    const cited = await get('GetSpecJSON', citedSpecId)
    let citedVersion = 0
    for (const item of cited.revisions) {
      if (item.blockHeight > height ||
          (item.blockHeight === height && item.prId !== 0 && !await precededGrant(item.prId))) break
      citedVersion = item.version
    }
    await creditPool(cited, citedVersion, pool)
    remaining -= pool
  }

  const proposer = amount * proposerBps / bpsScale
  credit(pr.author, proposer)
  await creditPool(spec, version, remaining - proposer)
  if ([...credits.values()].reduce((sum, value) => sum + value, 0n) !== amount) {
    throw new Error('Grant allocations do not sum to the execution grant.')
  }
  return [...credits]
}
