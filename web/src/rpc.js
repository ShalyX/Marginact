import { rpcOrigin } from './rpc-origin.js'

export { rpcOrigin }
export const realm = 'gno.land/r/g1gd99p6w5y6ydj5wajt5pn3rvgc0ec0j7c67fkc/colophon'
export const targetRealm = realm + '_target'
const nativeOrigin = 'https://onyx.testnets.gno.land'
const decoder = new TextDecoder()
const encoder = new TextEncoder()
const bytes = encoded => Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
const hex = data => Array.from(data, byte => byte.toString(16).padStart(2, '0')).join('')
const realmPath = /^gno\.land\/r\/[a-zA-Z0-9_]+\/[a-zA-Z0-9_]+$/

// The documented historical example. Use these facts to match the live indexed
// transaction without asking the RPC for the current charter or proposal.
export const recordedAmendment = {
  hash: 'd9478646317b7d6b7ea49a26aa4acd16dc02446c3c3ea5a9c87d0605c445f390',
  charter: { slug: 'tavern-sandbox' },
  proposal: {
    id: 1, charterId: 2, specId: 3, specCode: 'RFC-003',
    title: 'Lower sandbox fee from 250 to 150',
    status: 'EXECUTED', baseVersion: 1, executedVersion: 2, executedHeight: 1607795,
    action: { hasAction: true, targetPkgPath: targetRealm, paramKey: 'SandboxFeeBps', expectedOldVal: '250', proposedNewVal: '150' }
  }
}

export const native = (path = '', pkg = realm) =>
  nativeOrigin + '/' + (realmPath.test(pkg) ? pkg : realm).slice('gno.land/'.length) + (path ? ':' + path : '')
export const txUrl = hash => rpcOrigin + '/tx?hash=0x' + hash

async function rpc(path, params = {}) {
  const response = await fetch(rpcOrigin + path + '?' + new URLSearchParams(params), {
    signal: AbortSignal.timeout(10000), cache: 'no-store'
  })
  if (!response.ok) throw new Error('Onyx RPC returned HTTP ' + response.status + '.')
  const body = await response.json()
  if (!body.result) throw new Error('The requested record is unavailable on Onyx.')
  return body.result
}

export async function liveOnyxHeight() {
  const { node_info: node, sync_info: sync } = await rpc('/status')
  const height = Number(sync?.latest_block_height)
  const time = Date.parse(sync?.latest_block_time)
  if (node?.network !== 'onyx-1' || sync?.catching_up !== false ||
      !Number.isSafeInteger(height) || height < 1 ||
      !Number.isFinite(time) || Math.abs(Date.now() - time) > 120_000) {
    throw new Error('Onyx has not returned a current block. Wait and check again.')
  }
  return height
}

async function query(path, input) {
  const result = await rpc('/abci_query', {
    path: JSON.stringify(path), data: '0x' + hex(encoder.encode(input))
  })
  const value = result.response?.ResponseBase
  if (!value?.Data || value.Error) throw new Error('The Onyx realm could not return this record.')
  return decoder.decode(bytes(value.Data))
}

export async function evalString(method, args = [], pkg = realm) {
  if (!realmPath.test(pkg) || !/^[A-Z][A-Za-z0-9]+$/.test(method)) throw new Error('Invalid query.')
  const argumentList = args.map(arg => {
    if (typeof arg === 'bigint' || Number.isSafeInteger(arg)) return String(arg)
    if (typeof arg === 'string') return JSON.stringify(arg)
    throw new Error('Invalid query argument.')
  })
  const value = await query('vm/qeval', pkg + '.' + method + '(' + argumentList.join(',') + ')')
  const literal = /^\(("(?:[^"\\]|\\.)*") string\)/s.exec(value)
  if (!literal) throw new Error('Onyx returned an unexpected query format.')
  return JSON.parse(literal[1])
}

export async function get(method, ...args) {
  const value = JSON.parse(await evalString(method, args), (key, number, context) =>
    typeof number === 'number' && !Number.isSafeInteger(number) && /^-?\d+$/.test(context?.source ?? '')
      ? BigInt(context.source)
      : number
  )
  if (value.error) throw new Error(value.error)
  return value
}

export const renderNative = (path, pkg = realm) => query('vm/qrender', pkg + ':' + path)

const attributes = event => Object.fromEntries((event.attrs ?? []).map(({ key, value }) => [key, value]))

export async function indexedTransaction(hash) {
  const record = await rpc('/tx', { hash: '0x' + hash })
  const base = record.tx_result?.ResponseBase
  if (!base || !record.hash || hex(bytes(record.hash)) !== hash) return null
  return {
    reverted: Boolean(base.Error),
    events: (base.Events ?? []).filter(event => event.pkg_path === realm)
      .map(event => ({ type: event.type, data: attributes(event) }))
  }
}

export async function blockTransactions(height) {
  const { block } = await rpc('/block', { height })
  const txs = block?.data?.txs || []
  const hashes = await Promise.all(txs.map(async tx => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(tx))))))
  const records = await Promise.allSettled(hashes.map(async hash => ({
    hash, record: await rpc('/tx', { hash: '0x' + hash })
  })))
  return records.filter(entry => entry.status === 'fulfilled').map(entry => entry.value)
}

export async function queueReceipt(pr) {
  const records = await blockTransactions(pr.timelockStartHeight)
  for (const { hash, record } of records) {
    const result = record.tx_result?.ResponseBase
    if (!result || result.Error || String(record.height) !== String(pr.timelockStartHeight)) continue
    for (const event of result.Events ?? []) {
      const data = attributes(event)
      if (event.pkg_path === realm && data.prID === String(pr.id) && data.charterID === String(pr.charterId) &&
        event.type === 'PRTimelocked' && data.timelockEnd === String(pr.timelockEndHeight) && data.conviction && data.threshold) {
        return { hash, conviction: data.conviction, threshold: data.threshold }
      }
    }
  }
  return null
}

export async function receipt(pr, indexedHash) {
  const records = indexedHash
    ? [{ hash: indexedHash, record: await rpc('/tx', { hash: '0x' + indexedHash }) }]
    : await blockTransactions(pr.executedHeight)
  for (const { hash, record } of records) {
    if (indexedHash && (!record.hash || hex(bytes(record.hash)) !== indexedHash)) continue
    const result = record.tx_result?.ResponseBase
    if (!result || result.Error || String(record.height) !== String(pr.executedHeight)) continue
    const match = event => {
      const data = attributes(event)
      return data.prID === String(pr.id) && data.charterID === String(pr.charterId) && data.specID === String(pr.specId)
    }
    const enactment = result.Events?.find(event => event.type === 'PRExecuted' && event.pkg_path === realm && match(event))
    if (!enactment) continue
    const enacted = attributes(enactment)
    if (enacted.newVersion !== String(pr.executedVersion) ||
      (pr.requestedUgnot != null && enacted.grantUgnot !== String(pr.requestedUgnot))) continue
    if (!pr.action.hasAction) {
      if (enacted.action ||
        result.Events.some(event => event.type === 'GovernedParamUpdated' && match(event))) continue
      return { hash, height: record.height, enacted }
    }
    const mutation = result.Events.find(event => event.type === 'GovernedParamUpdated' &&
      event.pkg_path === pr.action.targetPkgPath && match(event))
    if (!mutation) continue
    const changed = attributes(mutation)
    if (changed.governor === realm && changed.specVersion === enacted.newVersion &&
      changed.param === pr.action.paramKey && changed.oldVal === pr.action.expectedOldVal &&
      changed.newVal === pr.action.proposedNewVal) {
      return { hash, height: record.height, enacted, changed }
    }
  }
  throw new Error('The execution record could not be matched to its transaction events.')
}
