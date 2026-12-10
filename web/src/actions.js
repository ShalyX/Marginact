import { get, native, realm, rpcOrigin, txUrl } from './rpc.js'

const dialog = document.querySelector('#action-review')
const addressPattern = /^g1[0-9a-z]{38}$/
const hexHash = /^(?:0x)?[0-9a-f]{64}$/i
const base64Hash = /^[A-Za-z0-9+/]{43}=$/
const storageKey = 'marginact-pending-onyx'
const friendly = {
  AllocateStake: 'Set conviction allocation', QueueTimelock: 'Queue amendment',
  ExecutePR: 'Execute amendment', Ragequit: 'Withdraw minority shares',
  RebasePR: 'Rebase amendment', SubmitPatchPR: 'Submit amendment',
  TipSpec: 'Tip specification', ClaimPatronage: 'Claim patronage',
  JoinCharterWithMinimum: 'Join charter', PublishSpec: 'Publish specification'
}

export function preparedWalletReview() {
  const stored = document.querySelector('#prepared-wallet-review')
  return stored ? JSON.parse(stored.textContent) : null
}

export function integer(input, min = 0n) {
  if (!/^\d{1,19}$/.test(input)) throw new Error('Enter a whole number.')
  const value = BigInt(input)
  if (value < min || value > 9223372036854775807n) throw new Error('The amount is outside the permitted range.')
  return value
}

function normalizeTransactionHash(value) {
  if (typeof value !== 'string') return null
  if (hexHash.test(value)) return value.replace(/^0x/i, '').toLowerCase()
  if (!base64Hash.test(value)) return null
  const bytes = atob(value)
  if (bytes.length !== 32 || btoa(bytes) !== value) return null
  return Array.from(bytes, byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('')
}

export async function account(connect = false) {
  if (!window.adena?.GetAccount) throw new Error('Adena is unavailable. You can continue reading or use the native Onyx links.')
  if (connect) {
    const connected = await window.adena.AddEstablish('Marginact Studio')
    if (connected.status !== 'success' && !['ALREADY_ESTABLISHED', 'ALREADY_CONNECTED'].includes(connected.type)) {
      throw new Error('Adena connection was declined or unavailable.')
    }
  }
  const result = await window.adena.GetAccount()
  if (result.status !== 'success' || !addressPattern.test(result.data?.address)) {
    throw new Error('Adena did not provide a connected account.')
  }
  if (result.data.chainId !== 'onyx-1') throw new Error('Switch Adena to the onyx-1 network and try again.')
  return result.data
}

function readPending() {
  const value = localStorage.getItem(storageKey)
  return value ? JSON.parse(value) : null
}

export async function inspectPending() {
  const prepared = preparedWalletReview()
  const submittedHash = prepared?.readOnly && normalizeTransactionHash(prepared.submittedHash)
  const pending = readPending() ?? (submittedHash ? { hash: submittedHash } : null)
  if (!pending) return null
  if (!pending.hash) return { ...pending, unknown: true }
  const response = await fetch(txUrl(pending.hash), {
    cache: 'no-store', signal: AbortSignal.timeout(8000)
  })
  if (!response.ok) return { ...pending, unknown: true }
  const base = (await response.json()).result?.tx_result?.ResponseBase
  if (!base) return { ...pending, unknown: true }
  localStorage.removeItem(storageKey)
  return { ...pending, reverted: Boolean(base.Error) }
}

export async function review({ action, args = [], send = '', preflight, summary, nativePath, onResult, trigger }) {
  const title = friendly[action]
  if (!title) throw new Error('Unknown action.')
  const prepared = preparedWalletReview()
  if (prepared?.readOnly) throw new Error('This prepared transaction has already been submitted for review on Onyx.')
  if (readPending()) throw new Error('A prior transaction needs review. Check it on Onyx or in Adena before making another request.')
  const signer = await account(true)
  const message = { caller: signer.address, send, pkg_path: realm, func: action, args: args.map(String) }
  if (prepared && (prepared.message['@type'] !== '/vm.m_call' ||
      Object.entries(message).some(([key, value]) => JSON.stringify(prepared.message[key]) !== JSON.stringify(value)))) {
    throw new Error('This action differs from the prepared wallet review.')
  }
  if (prepared && !window.adena.SignTx) throw new Error('Adena signed transaction review is unavailable in this browser.')
  const fingerprint = await preflight(signer.address)
  dialog.replaceChildren()
  dialog.setAttribute('aria-labelledby', 'action-heading')
  const heading = document.createElement('h2')
  heading.id = 'action-heading'
  heading.textContent = title
  const detail = document.createElement('p')
  detail.textContent = summary
  const payload = document.createElement('pre')
  payload.textContent = ['Network: onyx-1', 'Signer: ' + signer.address, 'Realm: ' + realm, 'Call: ' + action,
    'Arguments: ' + JSON.stringify(args.map(String)), 'Transfer: ' + (send || '0ugnot')].join('\n')
  const tip = document.createElement('p')
  tip.textContent = prepared
    ? 'Maximum network fee: ' + prepared.fee + ' ugnot. Storage cap: ' + prepared.message.max_deposit + '.'
    : 'Adena shows the transaction fee before you approve.'
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  const controls = document.createElement('div')
  controls.className = 'linkrow'
  const cancel = document.createElement('button')
  cancel.textContent = 'Cancel'
  cancel.onclick = () => dialog.close()
  const sendButton = document.createElement('button')
  sendButton.textContent = 'Open Adena'
  const handoff = document.createElement('a')
  handoff.href = native(nativePath)
  handoff.textContent = 'Open native Onyx record'
  controls.append(cancel, sendButton, handoff)
  dialog.append(heading, detail, payload, tip, status, controls)
  const restoreFocus = trigger || document.activeElement
  dialog.addEventListener('close', () => restoreFocus?.focus(), { once: true })
  dialog.showModal()
  cancel.focus()

  sendButton.onclick = async () => {
    sendButton.disabled = true
    status.textContent = 'Rechecking the account and chain state…'
    let sentToWallet = false
    try {
      if (readPending()) throw new Error('A prior action already needs transaction review.')
      const latestSigner = await account()
      if (latestSigner.address !== signer.address || await preflight(signer.address) !== fingerprint) {
        throw new Error('The account or action details changed. Close this review and check the updated details.')
      }
      localStorage.setItem(storageKey, JSON.stringify({ action, caller: signer.address, at: Date.now() }))
      sentToWallet = true
      const response = prepared
        ? await requestPreparedSignature(prepared)
        : await window.adena.DoContract({ tx: { messages: [{ type: '/vm.m_call', value: message }] } })
      if (['TRANSACTION_REJECTED', 'USER_REJECTED', 'CONTRACT_REJECTED', 'SIGN_REJECTED'].includes(response.type)) {
        localStorage.removeItem(storageKey)
        throw new Error('You declined the request in Adena.')
      }
      if (prepared && response.status === 'failure') {
        localStorage.removeItem(storageKey)
        throw new Error('Adena could not sign the request. Check the account and try again.')
      }
      const hash = normalizeTransactionHash(response.data?.hash ?? response.data?.txHash)
      if (hash) {
        localStorage.setItem(storageKey, JSON.stringify({ action, hash }))
        status.textContent = prepared ? 'Signature recorded. Check Onyx for the transaction result.'
          : 'Transaction submitted. Check its Onyx result before relying on it.'
      } else {
        status.textContent = 'Adena returned no transaction hash. Check its activity before making any new request.'
      }
      onResult?.()
    } catch (error) {
      status.textContent = sentToWallet && readPending()
        ? 'The wallet response was interrupted. Check Adena activity before making any new request.'
        : error.message
      if (!readPending()) sendButton.disabled = false
    }
  }
}

async function requestPreparedSignature(prepared) {
  const { '@type': type, ...value } = prepared.message
  const signed = await window.adena.SignTx({
    messages: [{ type, value }],
    fee: { amount: [{ denom: 'ugnot', amount: String(prepared.fee) }], gas: String(prepared.gas) },
    gasFee: prepared.fee, gasWanted: prepared.gas, memo: '', networkInfo: { chainId: 'onyx-1' }
  })
  if (signed.status !== 'success' || typeof signed.data?.encodedTransaction !== 'string') return signed
  const captured = await fetch('/capture/' + prepared.nonce, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ encodedTransaction: signed.data.encodedTransaction })
  })
  if (!captured.ok) throw new Error('Unable to record the signature.')
  return { data: await captured.json() }
}

export async function allocationCheck(prId, charterId, address, amount) {
  const [pr, member] = await Promise.all([get('GetPRJSON', prId), get('GetMemberJSON', charterId, address)])
  if (pr.status !== 'ACCUMULATING') throw new Error('This amendment is unavailable for allocation.')
  const existing = member.allocations.find(item => item.prId === pr.id)?.amount ?? 0
  if (!existing && amount > 0n && member.allocations.length >= 12) throw new Error('This account has 12 active allocations.')
  if (amount > BigInt(member.shares) - BigInt(member.totalAllocated) + BigInt(existing)) {
    throw new Error('Insufficient unallocated shares.')
  }
  return [pr.status, member.shares, member.totalAllocated, existing].join('/')
}

export function cli(action, args, send = '') {
  const quote = value => "'" + String(value).replaceAll("'", "'\\''") + "'"
  return ['gnokey maketx call', '-simulate only', '-remote ' + rpcOrigin, '-chainid onyx-1', '-pkgpath ' + quote(realm),
    '-func ' + action, ...args.map(arg => '-args ' + quote(arg)), ...(send ? ['-send ' + quote(send)] : []),
    '-gas-fee <review-fee>', '-gas-wanted <review-gas-limit>', '<your-key>'].join(' ')
}
