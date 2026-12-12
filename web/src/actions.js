import { get, indexedTransaction, liveOnyxHeight, native, realm, rpcOrigin } from './rpc.js'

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
  CreateCharter: 'Create charter', JoinCharterWithMinimum: 'Join charter', PublishSpec: 'Publish specification'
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

function isCurrentPending(pending) {
  return JSON.stringify(readPending()) === JSON.stringify(pending)
}

export async function reconcileUnhashedAmendment(legacyDraft) {
  const pending = readPending()
  if (pending?.action !== 'SubmitPatchPR' || pending.hash) {
    throw new Error('This request needs transaction hash recovery.')
  }

  const draft = pending.submission ?? legacyDraft
  const title = draft?.title?.trim()
  const recorded = pending.confirmation?.attributes
  if (!title || !Number.isSafeInteger(draft.charterId) || !Number.isSafeInteger(draft.specId) ||
      (recorded && (String(recorded.charterID) !== String(draft.charterId) ||
        String(recorded.specID) !== String(draft.specId)))) {
    throw new Error('Open the original amendment draft and enter its exact title before checking Onyx.')
  }

  const signer = await account()
  if (signer.address !== pending.caller) throw new Error('Switch Adena to the wallet that opened this request.')
  const head = await liveOnyxHeight()
  const charter = await get('GetCharterJSON', draft.charterId)
  if (charter.id !== draft.charterId || !charter.specs.some(spec => spec.id === draft.specId) ||
      !Number.isSafeInteger(charter.chainHeight) || charter.chainHeight < head ||
      charter.chainHeight <= (draft.height ?? 0)) {
    throw new Error('Onyx has not returned a newer charter record. Wait and check again.')
  }

  const matches = await Promise.all(charter.prs
    .filter(pr => pr.specId === draft.specId && pr.title.trim() === title)
    .map(async candidate => {
      const pr = await get('GetPRJSON', candidate.id)
      if (pr.id !== candidate.id || pr.charterId !== draft.charterId || pr.specId !== draft.specId ||
          !addressPattern.test(pr.author)) throw new Error('Onyx could not verify a possible match. Check again.')
      return pr
    }))
  if (!isCurrentPending(pending)) throw new Error('The pending action changed. Check it again.')
  const existing = matches.filter(pr => pr.author === pending.caller)
  if (existing.length) return { existing, slug: charter.slug }

  localStorage.removeItem(storageKey)
  return { height: charter.chainHeight }
}

export async function inspectPending() {
  const prepared = preparedWalletReview()
  const submittedHash = prepared?.readOnly && normalizeTransactionHash(prepared.submittedHash)
  const pending = readPending() ?? (submittedHash ? { hash: submittedHash } : null)
  if (!pending) return null
  if (!pending.hash) return { ...pending, unknown: true }
  const indexed = await indexedTransaction(pending.hash).catch(() => null)
  if (!indexed) return { ...pending, unknown: true }
  const event = pending.confirmation && matchingEvent(indexed, pending)
  if (pending.confirmation && !indexed.reverted && !event) return { ...pending, unmatched: true }
  if (readPending()?.hash === pending.hash) localStorage.removeItem(storageKey)
  return { ...pending, reverted: indexed.reverted, event }
}

function matchingEvent(indexed, pending) {
  const { type, attributes, authorField } = pending.confirmation
  return indexed.events.find(event =>
    event.type === type &&
    (!authorField || event.data[authorField] === pending.caller) &&
    Object.entries(attributes).every(([key, value]) => event.data[key] === String(value))
  )?.data
}

export async function recoverPending(hashInput) {
  const pending = readPending()
  if (!pending?.confirmation) throw new Error('There is no pending action to recover.')
  const hash = normalizeTransactionHash(hashInput.trim())
  if (!hash) throw new Error('Enter a transaction hash from Adena activity.')
  const indexed = await indexedTransaction(hash).catch(() => null)
  if (!indexed || indexed.reverted || !matchingEvent(indexed, pending)) {
    throw new Error('This hash does not confirm the pending action. Check Adena activity or try again once Onyx indexes it.')
  }
  if (!isCurrentPending(pending)) throw new Error('The pending action changed. Check it again.')
  localStorage.setItem(storageKey, JSON.stringify({ ...pending, hash }))
}

export async function review({ action, args = [], send = '', preflight, summary, nativePath, confirmation, onResult, trigger }) {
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
      const pending = { action, caller: signer.address, confirmation, at: Date.now() }
      if (action === 'SubmitPatchPR' && !prepared) {
        const [charterId, specId, title] = args
        const charter = await get('GetCharterJSON', charterId)
        pending.submission = { charterId, specId, title, height: charter.chainHeight }
      }
      if (readPending()) throw new Error('A prior action already needs transaction review.')
      localStorage.setItem(storageKey, JSON.stringify(pending))
      sentToWallet = true
      const response = prepared
        ? await requestPreparedSignature(prepared)
        : await window.adena.DoContract({ messages: [{ type: '/vm.m_call', value: message }] })
      if (!isCurrentPending(pending)) return
      if (response.status === 'failure' && response.type === 'INVALID_FORMAT') {
        localStorage.removeItem(storageKey)
        throw new Error('Adena rejected the transaction format before signing.')
      }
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
        localStorage.setItem(storageKey, JSON.stringify({ ...pending, hash }))
        status.textContent = prepared ? 'Signature recorded. Check Onyx for the transaction result.'
          : 'Transaction submitted. Check its Onyx result before relying on it.'
      } else {
        status.textContent = 'Adena returned no transaction hash. Check its activity before making any new request.'
      }
      if (!prepared) dialog.close()
      onResult?.({ focus: !prepared })
    } catch (error) {
      status.textContent = sentToWallet && readPending()
        ? 'The wallet response was interrupted. Check Adena activity before making any new request.'
        : error.message
      if (sentToWallet && readPending() && confirmation) {
        dialog.close()
        onResult?.({ focus: true })
      }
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
