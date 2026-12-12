import { evalString, get, native, queueReceipt, receipt, recordedAmendment, renderNative, targetRealm, txUrl } from './rpc.js'
import { executedGrantSplit } from './grant.js'
import { account, allocationCheck, cli, inspectPending, integer, preparedWalletReview, reconcileUnhashedAmendment, recoverPending, review } from './actions.js'

const main = document.querySelector('#main')
const charterCadence = { halfLife: 8, timelock: 6, spendCapBps: 4000 }
const charterSlug = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/
const recordId = /^[1-9]\d{0,14}$/
const money = new Intl.NumberFormat('en-US')
const number = value => value == null ? 'Unavailable' : money.format(value)
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]))
const link = (href, text) => '<a href="' + escape(href) + '">' + escape(text) + '</a>'
const text = value => escape(value || 'Unavailable')
const charterPath = charter => '/charters/' + charter.slug
const specPath = (charter, id) => charterPath(charter) + '/specs/' + id
const patchPath = (charter, id) => charterPath(charter) + '/patches/' + id
const humanStatus = value => ({
  ACCUMULATING: 'Accumulating conviction', TIMELOCKED: 'Timelocked', EXECUTED: 'Executed on Onyx',
  NEEDS_REBASE: 'Rebase required', REJECTED: 'Rejected'
}[value] || value)
const facts = rows => '<dl class="facts">' + rows.map(([label, value]) =>
  '<div><dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd></div>').join('') + '</dl>'
const links = (...items) => '<div class="linkrow">' + items.join('') + '</div>'
const meta = label => '<p class="meta">' + escape(label) + '</p>'
const headline = (label, title, detail = '', extra = '') =>
  '<header class="tophead"><div>' + meta(label) + '<h1>' + escape(title) + '</h1>' +
  (detail ? '<p class="deck">' + escape(detail) + '</p>' : '') + '</div>' + extra + '</header>'
const notice = message => '<p class="notice">' + escape(message) + '</p>'
const button = (id, label) => '<button id="' + id + '" type="button">' + escape(label) + '</button>'
const input = (name, label, value = '', modes = '') => '<label>' + escape(label) + '<input name="' + name +
  '" autocomplete="off" value="' + escape(value) + '" ' + modes + '></label>'
const area = (name, label, value, rows = 6) => '<label>' + escape(label) + '<textarea name="' + name + '" rows="' + rows + '">' + escape(value) + '</textarea></label>'

function route() {
  if (/^\/new-charter\/?$/.test(location.pathname)) return { create: true }
  const pieces = location.pathname.split('/').filter(Boolean)
  const chars = /^\/charters\/([a-z0-9-]+)(?:\/(specs|patches)\/([1-9]\d{0,14})(?:\/(amend|versions\/[1-9]\d{0,12}|rebase|exit|receipt))?)?\/?$/
  if (!pieces.length) return {}
  const match = chars.exec(location.pathname)
  if (!match) throw new Error('Studio route not found.')
  const [, slug, kind, id, view] = match
  if (view && !(kind === 'specs' ? /^amend$|^versions\// : /^(rebase|exit|receipt)$/).test(view)) {
    throw new Error('Studio route not found.')
  }
  return { slug, kind, id: Number(id), view }
}

function breadcrumb(charter, spec, pr) {
  const items = [link('/', 'Charters'), charter && link(charterPath(charter), charter.slug),
    spec && link(specPath(charter, spec.id), spec.code), pr && link(patchPath(charter, pr.id), 'PR #' + pr.id)]
  return '<nav class="crumb" aria-label="Breadcrumb">' + items.filter(Boolean).map((item, index) =>
    '<span class="crumb-step">' + (index ? '<span aria-hidden="true">/</span>' : '') + item + '</span>').join('') + '</nav>'
}

function diff(contents, highlighted) {
  const lines = String(contents).split('\n')
  let oldLine = 1
  let newLine = 1
  const rows = []
  for (const line of lines) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (header) { oldLine = Number(header[1]); newLine = Number(header[2]); continue }
    if (line.startsWith('--- ') || line.startsWith('+++ ')) continue
    const type = line.startsWith('-') ? 'old' : line.startsWith('+') ? 'new' : ''
    const body = line.slice(1)
    const lineNumber = type === 'old' ? oldLine++ : newLine++
    if (!type) oldLine++
    if (!line || (highlighted && (!type || !body.trim().startsWith('@param[' + highlighted + ']')))) continue
    rows.push('<li class="' + type + '"><span aria-hidden="true">' + lineNumber +
      '</span><span aria-hidden="true">' + (type === 'old' ? '−' : type === 'new' ? '+' : '·') +
      '</span><code>' + (type ? '<span class="sr">' + (type === 'old' ? 'Removed, ' : 'Added, ') + '</span>' : '') +
      escape(body) + '</code></li>')
  }
  return rows.length ? '<ol class="diff" aria-label="Myers unified diff">' + rows.join('') + '</ol>' : notice('No changed lines to display.')
}

function paginate(rows, key, item) {
  const pageSize = 15
  const query = new URLSearchParams(location.search)
  const total = Math.max(1, Math.ceil(rows.length / pageSize))
  const selected = Number(query.get(key))
  const page = Math.min(total, Number.isInteger(selected) && selected > 0 ? selected : 1)
  const pageLink = (value, label) => {
    query.set(key, value)
    return link('?' + query.toString() + '#' + key, label)
  }
  return rows.length
    ? '<ul class="register">' + rows.slice((page - 1) * pageSize, page * pageSize).map(item).join('') +
      '</ul>' + (total > 1 ? links(page > 1 ? pageLink(page - 1, 'Previous page') : '',
        meta('Page ' + page + ' of ' + total), page < total ? pageLink(page + 1, 'Next page') : '') : '')
    : notice(key === 'proposals' ? 'No amendments have been submitted.' : 'No specifications have been published.')
}

function registry(overview) {
  return headline('Governance registry · onyx-1', 'Charters', 'Open a charter to read its specifications and track proposed amendments.',
    links(link('/new-charter', 'Create charter'))) +
    '<ul class="register charters">' + overview.charters.map(charter =>
      '<li><div><h2>' + link(charterPath(charter), charter.name) + '</h2>' + meta(charter.slug) + '</div>' +
      '<div>' + meta(number(charter.specCount) + ' specifications · ' + number(charter.prCount) + ' amendments') +
      meta('Voting half-life ' + number(charter.halfLifeBlocks) + ' blocks · timelock ' + number(charter.timelockBlocks) + ' blocks') + '</div></li>'
    ).join('') + '</ul>' + meta('Observed block ' + number(overview.chainHeight))
}

function createCharterView() {
  return '<nav class="crumb" aria-label="Breadcrumb">' + link('/', 'Charters') + '</nav>' +
    headline('Governance registry · onyx-1', 'Create a charter', 'Start a charter on Onyx Testnet, then share it so teammates can join.',
      links(link('#charter-wallet', 'Wallet setup'))) +
    '<div class="desk"><form id="create-charter" class="sheet form"><h2>Charter details</h2>' +
    input('charterName', 'Name', '', 'required maxlength="120"') +
    input('slug', 'Link slug', '', 'required minlength="2" maxlength="40" pattern="[a-z0-9][a-z0-9\\x2D]{0,38}[a-z0-9]" spellcheck="false" autocapitalize="off" aria-describedby="slug-help"') +
    '<p id="slug-help" class="notice">Use 2–40 lowercase letters, numbers or hyphens. Start and end with a letter or digit.</p>' +
    input('deposit', 'Starting deposit (ugnot)', '1000', 'required inputmode="numeric" aria-describedby="deposit-help"') +
    '<p id="deposit-help" class="notice">At least 1,000 ugnot. Each ugnot deposited mints one voting share for the creator. Network fees and any storage deposit are separate.</p>' +
    facts([['Voting half-life', charterCadence.halfLife + ' blocks'], ['Timelock', charterCadence.timelock + ' blocks'],
      ['Treasury spend cap per amendment', (charterCadence.spendCapBps / 100) + '%']]) +
    '<button>Review charter creation</button><div role="status"></div></form>' +
    '<aside class="authority" id="charter-wallet"><h2>Set up your wallet</h2><ol class="stages">' +
    '<li>Install Adena and select <strong>onyx-1</strong>.</li>' +
    '<li>Fund your wallet with test GNOT from the faucet.</li>' +
    '<li>Keep enough for the charter deposit and transaction costs.</li></ol>' +
    links(link('https://docs.gno.land/users/third-party-wallets/', 'Adena setup'),
      link('https://faucet.gno.land/', 'Onyx faucet')) +
    button('check-charter-wallet', 'Check wallet network') + '<p id="charter-wallet-status" role="status"></p></aside></div>'
}

function charterView(charter) {
  const amendments = [...charter.prs].reverse()
  return breadcrumb(charter) + headline('Charter · ' + charter.slug, charter.name) +
    links(button('copy-charter', 'Copy charter link'), !charter.specs.length ? link('#publish-specification', 'Publish the first specification') : '') +
    '<p id="share-charter-status" role="status"></p>' +
    '<div class="desk"><section class="sheet"><h2 id="proposals">Amendments</h2>' +
    paginate(amendments, 'proposals', pr => '<li>' + link(patchPath(charter, pr.id), 'PR #' + pr.id + ' · ' + pr.title) +
      meta(humanStatus(pr.status)) + '</li>') + '<h2 id="specifications">Specifications</h2>' +
    paginate(charter.specs, 'specifications', spec => '<li>' +
      link(specPath(charter, spec.id), spec.code + ' · ' + spec.title) + meta('v' + spec.version) + '</li>') +
    '</section><aside class="authority"><h2>Charter treasury</h2>' + facts([
      ['Governance treasury', number(charter.governanceTreasuryUgnot) + ' ugnot'], ['Issued shares', number(charter.totalShares)],
      ['Voting half-life', number(charter.params.halfLifeBlocks) + ' blocks'], ['Timelock', number(charter.params.timelockBlocks) + ' blocks']
    ]) + '<h3>Membership and patronage</h3>' + button('member', 'Read my balances') +
    '<div id="member-result" role="status"></div>' +
    '<form id="join"><h3>Join charter</h3>' + input('deposit', 'Deposit (ugnot)', '', 'inputmode="numeric" required') +
    '<button>Check guarded join quote</button><div role="status"></div></form>' +
    links(link(native('charter/' + charter.id), 'Open native charter')) +
    '</aside></div><details id="publish-specification" class="outcome"' + (!charter.specs.length ? ' open' : '') + '><summary>Publish a specification</summary>' +
    '<form id="publish" class="sheet">' + input('code', 'Specification code', '', 'required maxlength="24"') +
    input('title', 'Title', '', 'required maxlength="120"') + area('content', 'Specification text', '') +
    input('citations', 'Upstream citations (spec ID:bps, comma-separated)') +
    '<button>Review publication</button><div role="status"></div></form></details>' +
    meta('Observed block ' + number(charter.chainHeight))
}

function specView(charter, spec, version, rendered) {
  const base = specPath(charter, spec.id)
  const path = 'spec/' + spec.id + (version ? '/v/' + version : '')
  const older = version && version !== spec.version
  const marker = '## Snapshot Text (`v' + version + '`)'
  const snapshot = older ? rendered.slice(rendered.indexOf(marker) + marker.length).trim() : ''
  const fenced = /^(`{3,}|~{3,})markdown\r?\n([\s\S]*)\r?\n\1$/.exec(snapshot)
  if (older && (!rendered.includes(marker) || !fenced)) throw new Error('The native record did not provide the requested version snapshot.')
  const content = older ? fenced[2] : spec.content
  const directives = [...new Set(content.split('\n').map(line => /^@param\[([A-Za-z0-9_]+)\]/.exec(line)?.[1]).filter(Boolean))]
  const seen = new Set()
  return breadcrumb(charter, spec) + headline(spec.code + ' · Revision ' + (version ?? spec.version), spec.title,
    older ? 'Native immutable revision record' : 'Canonical specification') +
    '<div class="desk"><article class="sheet"><h2>Specification text</h2>' +
    (directives.length ? links(...directives.map(key => link('#clause-' + key, 'Find ' + key))) : '') +
    '<pre class="document">' + content.split('\n').map(line => {
      const key = /^@param\[([A-Za-z0-9_]+)\]/.exec(line)?.[1]
      if (!key) return escape(line)
      const id = seen.has(key) ? '' : ' id="clause-' + key + '"'
      seen.add(key)
      return '<span class="directive"' + id + '>' + escape(line) + '</span>'
    }).join('\n') + '</pre>' +
    links(link(native(path), 'Open native revision'), older ? link(base, 'Open canonical revision') : link(base + '/amend?intent=text', 'Draft text amendment'),
      older ? '' : link(base + '/amend', 'Draft amendment')) +
    '</article><aside class="authority"><h2>Revision lineage</h2><ul class="register">' +
    (spec.revisions ?? []).map(revision => '<li>' + link(base + '/versions/' + revision.version, 'Revision v' + revision.version) +
      meta('Block ' + number(revision.blockHeight)) + '</li>').join('') + '</ul>' +
    '<h3>Attribution</h3>' + facts([
      ['Author', spec.author], ['Co-authors', number(spec.coAuthors?.length ?? 0)],
      ['Upstream citations', number(spec.citations?.length ?? 0)], ['Tips', number(spec.totalTipsUgnot) + ' ugnot'],
      ['Grants', number(spec.totalGrantsUgnot) + ' ugnot']
    ]) + (spec.citations ?? []).map(citation => meta('Spec #' + citation.citedSpecId + ' · ' + number(citation.bps) + ' bps')).join('') +
    (older ? '' : chartControl('lineage', 'Load on-chain lineage chart') + '<form id="tip">' +
      input('amount', 'Tip amount (ugnot)', '', 'inputmode="numeric" required') + '<button>Review tip</button><div role="status"></div></form>') +
    '</aside></div>'
}

function authority(charter, pr, result, queue) {
  const queued = pr.timelockStartHeight > 0
  const done = pr.status === 'EXECUTED'
  const mature = queued && pr.chainHeight >= pr.timelockEndHeight
  const progress = []
  if (!done) progress.push(['Conviction and execution threshold',
    number(pr.effectiveConviction) + ' / ' + number(pr.threshold) + ' at block ' + number(pr.chainHeight)])
  if (queued) progress.push(['Queue opened', 'Block ' + number(pr.timelockStartHeight) + ' · ' + (queue
    ? number(BigInt(queue.conviction)) + ' conviction / ' + number(BigInt(queue.threshold)) + ' required'
    : 'threshold floor ' + number(pr.queuedThreshold))],
    ['Timelock release', 'Block ' + number(pr.timelockEndHeight)])
  if (done) progress.push(['Execution recorded', 'Block ' + number(pr.executedHeight)])
  if (pr.status === 'NEEDS_REBASE') progress.push(['Consent needs renewal', 'Review the latest canonical revision before submitting a rebase.'])
  let operations = ''
  if (pr.status === 'ACCUMULATING') operations = '<form id="stake">' + input('shares', 'Allocate shares', '', 'inputmode="numeric" required') +
    '<button>Review allocation</button><p role="status"></p></form>' +
    (charter.activeTimelockPrId ? notice('PR #' + charter.activeTimelockPrId + ' is already in this charter’s timelock.') :
      pr.passable && pr.effectiveConviction >= pr.threshold ? button('queue', 'Review queue') :
      notice(pr.etaReachable && pr.etaBlocks > 0 ? 'At the current allocation, conviction reaches the threshold in about ' +
        number(pr.etaBlocks) + ' blocks.' : 'Queueing needs sufficient conviction from allocated shares and a proposal within the spend limit.'))
  if (pr.status === 'TIMELOCKED') operations = !mature
    ? notice('Wait until block ' + number(pr.timelockEndHeight) + ' to review execution.')
    : (!pr.action.hasAction || pr.paramBindingValid) && pr.passable &&
      pr.effectiveConviction >= pr.threshold && pr.effectiveConviction >= pr.queuedThreshold
      ? button('execute', 'Review execution') : notice('Execution needs current support at or above the threshold' +
        (pr.action.hasAction ? ' and a verified governed binding.' : '.'))
  if (!done) operations += button('refresh-ratification', 'Refresh Onyx status')
  return '<section class="authority" id="authority" tabindex="-1">' + meta('Ratification record') +
    '<h2>' + escape(humanStatus(pr.status)) + '</h2><ol class="stages">' +
    progress.map(([label, value]) => '<li><strong>' + escape(label) + '</strong>' + meta(value) + '</li>').join('') + '</ol>' +
    (queued ? '<details><summary>Queue and consent details</summary>' + facts([
      ['Queue-time share supply', number(pr.queuedShareSupply)], ['Queue threshold floor', number(pr.queuedThreshold)],
      ['Current conviction sample', number(pr.effectiveConviction) + ' at block ' + number(pr.chainHeight)],
      ['Within spend cap', pr.withinSpendCap ? 'Yes' : 'No'], ['Fast-forward', pr.fastForwarded ? 'Recorded' : 'None recorded']
    ]) + '</details>' : '') + chartControl('conviction', 'Load on-chain conviction chart') + operations +
    links(link(patchPath(charter, pr.id) + '/exit', 'Preview minority exit'),
      pr.status === 'NEEDS_REBASE' ? link(patchPath(charter, pr.id) + '/rebase', 'Compare and rebase') : '',
      queue ? link(txUrl(queue.hash), 'Inspect queue transaction') : '',
      result ? link(txUrl(result.hash), 'Inspect execution transaction') : '') + '<div id="authority-message" role="status"></div></section>'
}

function outcome(charter, pr, result, showHash = false) {
  if (pr.status !== 'EXECUTED') {
    return '<section class="outcome"><h2>Awaiting execution</h2>' +
      notice(pr.action.hasAction ? 'The current canonical revision and target stay in force until execution is confirmed.' :
        'The current canonical revision stays in force until execution is confirmed.') + '</section>'
  }
  if (!result) {
    const indexed = charter.slug === recordedAmendment.charter.slug && pr.id === recordedAmendment.proposal.id
    return '<section class="outcome outcome-recovery"><h2>Studio could not verify the receipt</h2>' +
      notice(indexed
        ? 'Retry the Studio read or open the indexed transaction for this recorded amendment.'
        : 'Retry the Studio read or check the native amendment record.') +
      links(indexed ? link(txUrl(recordedAmendment.hash), 'Verify the indexed Onyx receipt') : '',
        button('retry-receipt', 'Retry Studio receipt'), link(native('pr/' + pr.id), 'Read native PR #' + pr.id)) + '</section>'
  }
  const hasBps = result.changed && pr.action.targetPkgPath === targetRealm &&
    ['FeeBps', 'SandboxFeeBps'].includes(result.changed.param)
  return '<section class="outcome proof" id="outcome">' + meta('Confirmed on Onyx · block ' + number(Number(result.height))) +
    '<h2>' + (result.changed ? 'One receipt, two enacted changes' : 'Specification revision enacted') + '</h2>' +
    '<div class="paired"><div>' + meta('Canonical specification') + '<h3>' + escape(pr.specCode) + ' v' +
    escape(pr.baseVersion) + ' → v' + escape(result.enacted.newVersion) + '</h3>' +
    link(specPath(charter, pr.specId) + '/versions/' + result.enacted.newVersion, 'Read enacted revision') + '</div>' +
    (result.changed ? '<div>' + meta(result.changed.param + (hasBps ? ' · basis points' : '')) + '<h3>' + escape(result.changed.oldVal + ' → ' + result.changed.newVal) +
      '</h3>' + link(native('', pr.action.targetPkgPath), 'Open governed realm') + '</div>' : '') + '</div>' +
    facts([['Execution grant', number(BigInt(result.enacted.grantUgnot)) + ' ugnot'],
      ...(result.changed ? [] : [['Governed action', 'None']])]) +
    (showHash ? '<dl class="receipt-identifier"><div><dt>Receipt hash</dt><dd><code class="receipt-hash" translate="no">' +
      escape('0x' + result.hash) + '</code></dd></div></dl>' : '') +
    links(link(txUrl(result.hash), 'Read transaction receipt')) + '</section>'
}

function receiptView(charter, pr, result, grantSplit) {
  const grant = result && BigInt(result.enacted.grantUgnot)
  const split = grant > 0n ? '<section class="outcome" id="grant-allocation" aria-labelledby="grant-split"><h2 id="grant-split">Treasury grant split</h2>' +
    (grantSplit
      ? notice('Credits at execution, calculated from on-chain revision history. Recipients claim these credits separately.') +
        facts(grantSplit.map(([recipient, amount]) => [recipient, number(amount) + ' ugnot']))
      : notice('Recipient amounts are unavailable from the current Onyx records. The indexed receipt confirms the total grant.')) +
    '</section>' : ''
  main.innerHTML = breadcrumb(charter, { id: pr.specId, code: pr.specCode }, pr) +
    headline('Execution record · PR #' + pr.id, pr.title) + outcome(charter, pr, result, true) + split
}

function announceReceipt(result) {
  if (result) document.querySelector('#receipt-announcement').textContent =
    'Execution confirmed on Onyx at block ' + number(Number(result.height)) + '.'
}

function patchView(charter, pr, result, queue) {
  const action = pr.action
  const base = specPath(charter, pr.specId) + '/versions/' + pr.baseVersion
  return breadcrumb(charter, { id: pr.specId, code: pr.specCode }, pr) +
    headline('Amendment under governance · PR #' + pr.id, pr.title, pr.rationale,
      '<div class="head-state"><strong>' + escape(humanStatus(pr.status)) +
      '</strong><a class="jump" href="#authority">Jump to ratification</a></div>') +
    '<div class="desk"><article class="sheet" id="clause">' + meta(pr.specCode + ' · Base revision v' + pr.baseVersion) +
    '<h2>' + (action.hasAction ? 'Amended directive' : 'Proposed text changes') + '</h2>' +
    diff(pr.unifiedDiff, action.hasAction ? action.paramKey : '') + (action.hasAction ? facts([
      ['Bound key', action.paramKey], ['Governed realm', action.targetPkgPath.split('/').at(-1)],
      ['Binding', pr.paramBindingValid ? 'Verified by governor' : 'Unavailable or invalid'], ['Action tier', pr.tier]
    ]) : '') +
    links(link(base + (action.hasAction && /^[A-Za-z0-9_]+$/.test(action.paramKey) ? '#clause-' + action.paramKey : ''),
      'Read base revision v' + pr.baseVersion), action.hasAction ? link(native('', action.targetPkgPath), 'Open bound target') : '') +
    (action.hasAction ? '<details><summary>View full unified diff</summary>' + diff(pr.unifiedDiff) + '</details>' : '') +
    '</article>' + authority(charter, pr, result, queue) + '</div>' + outcome(charter, pr, result) +
    links(link(native('pr/' + pr.id), 'Open native PR #' + pr.id),
      result ? link(patchPath(charter, pr.id) + '/receipt?tx=' + result.hash, 'Open receipt view') : '')
}

function composer(charter, spec, pr, textOnly = false) {
  const action = pr?.action ?? {}
  return breadcrumb(charter, spec, pr) +
    headline(spec.code + ' · Canonical v' + spec.version,
      pr ? 'Rebase amendment' : textOnly ? 'Draft a text amendment' : 'Draft an amendment',
      pr ? 'A rebase clears prior support. Review the exact updated clause and renew consent on the canonical revision.' :
        textOnly ? 'Edit the specification text. This amendment has no governed target and requests 0 ugnot.' :
        'Review the exact Myers diff and parameter binding before opening a signing request.') +
    (pr ? links(link(specPath(charter, spec.id) + '/versions/' + pr.baseVersion, 'Read original base v' + pr.baseVersion)) +
      '<details open><summary>Original proposal hunks</summary>' + diff(pr.unifiedDiff) + '</details>' : '') +
    '<form id="composer" class="sheet form">' +
    '<div class="editor">' + area('base', 'Current canonical text', spec.content, 15).replace('<textarea ', '<textarea readonly ') +
    area('draft', 'Proposed text', spec.content, 15) + '</div>' +
    (pr ? '' : '<div class="editor">' + input('title', 'Amendment title', '', 'required maxlength="100"') +
      input('rationale', 'Rationale', '', 'required maxlength="500"') + '</div>') +
    (textOnly ? '' : '<fieldset><legend>Governed action</legend><div class="editor">' +
    '<label>Target realm<textarea class="realm-field" name="target" rows="3" autocomplete="off" spellcheck="false" autocapitalize="off"' +
    (pr ? ' readonly' : '') + '>' + escape(action.targetPkgPath) + '</textarea></label>' +
    [['key', 'Parameter key', action.paramKey],
      ['old', 'Expected old value', action.expectedOldVal], ['next', 'Proposed value', action.proposedNewVal]].map(([name, label, value]) =>
        input(name, label, value, pr ? 'readonly' : '')).join('') + '</div></fieldset>') +
    (pr || textOnly ? '' : '<div class="editor">' + input('grant', 'Requested grant (ugnot)', '0', 'inputmode="numeric" required') +
      input('weight', 'Proposer weight', '1', 'inputmode="numeric" required') + '</div>') +
    '<div class="linkrow"><button name="intent" value="preview">Preview Myers diff</button>' +
    '<button name="intent" value="sign">Review signing</button></div><div id="preview" role="status"></div></form>'
}

function exitView(charter, pr) {
  return breadcrumb(charter, { id: pr.specId, code: pr.specCode }, pr) +
    headline('Charter treasury · ' + charter.slug, 'Minority exit',
      'Check what your connected wallet can withdraw from the charter treasury.') +
    '<form class="sheet form" id="exit"><h2>Preview withdrawal</h2>' +
    input('shares', 'Shares to burn', '', 'inputmode="numeric" required') +
    '<div class="linkrow"><button name="intent" value="preview">Get Onyx quote</button><button name="intent" value="sign">Review withdrawal</button></div>' +
    '<div id="exit-quote" role="status"></div></form>'
}

let activeTrigger

function bind(id, event, callback, output) {
  const element = document.getElementById(id)
  if (!element) return
  element.addEventListener(event, async e => {
    e.preventDefault()
    const status = output ? document.getElementById(output) : element.querySelector('[role="status"]')
    const trigger = e.submitter ?? (event === 'click' ? element : null)
    if (trigger?.getAttribute('aria-disabled') === 'true') return
    if (trigger) {
      activeTrigger = trigger
      trigger.setAttribute('aria-disabled', 'true')
    }
    if (status) status.textContent = 'Checking Onyx…'
    try {
      await callback(e, status)
      if (status?.textContent === 'Checking Onyx…') status.textContent = ''
    } catch (error) {
      if (status) status.textContent = error.message
    } finally {
      if (trigger) trigger.removeAttribute('aria-disabled')
    }
  })
}

function prepare(config) {
  if (typeof config.args?.[0] === 'number' && !Number.isSafeInteger(config.args[0])) throw new Error('Invalid record ID.')
  return review({ ...config, onResult: setPending, trigger: activeTrigger })
}

async function setPending({ focus = false } = {}) {
  const element = document.querySelector('#pending')
  if (!element) return
  try {
    const item = await inspectPending()
    if (!item) return
    const originalDraft = document.querySelector('#composer[data-submission-charter]')
    const canReconcile = item.action === 'SubmitPatchPR' && !item.hash && (item.submission || originalDraft)
    const confirmed = item.event
    if (confirmed) {
      const { charterID, slug, specID, prID } = confirmed
      const path = item.confirmation.path
      if (item.action === 'CreateCharter' && charterSlug.test(slug) && recordId.test(charterID)) {
        location.assign(charterPath({ slug }))
        return
      }
      if (item.action === 'PublishSpec' && recordId.test(specID)) {
        location.assign(path + '/specs/' + specID)
        return
      }
      if (item.action === 'SubmitPatchPR' && recordId.test(prID)) {
        location.assign(path + '/patches/' + prID)
        return
      }
    }
    element.innerHTML = notice(item.unmatched ? 'The indexed transaction does not confirm this action. Check its hash in Adena.' :
      item.unknown ? (item.hash ? 'Waiting for Onyx to index the transaction.' :
        'Adena returned no hash. Check Adena activity before requesting another action.') :
        item.reverted ? 'The last transaction reverted on Onyx.' : 'The last transaction is indexed on Onyx.') +
      (item.hash ? links(link(txUrl(item.hash), 'Inspect submitted transaction')) : '') +
      (item.unknown || item.unmatched ? button('check-pending', 'Check transaction again') :
        button('refresh-record', 'Refresh record')) +
      (item.confirmation && (item.unknown || item.unmatched) ? '<form id="recover-pending">' +
        input('hash', 'Transaction hash from Adena', '', 'required spellcheck="false" autocapitalize="off"') +
        '<button>Verify transaction hash</button><p role="status"></p></form>' : '') +
      (canReconcile ? '<form id="reconcile-amendment">' +
        notice(item.submission ? 'Cancel any open Adena approval and check Activity for this amendment before unlocking.' :
          'Use the original amendment form and exact title. Cancel any open Adena approval and check Activity before unlocking.') +
        '<label><input type="checkbox" name="walletChecked" required> I canceled any open approval and Adena Activity shows no submission for this amendment.</label>' +
        '<button>Check Onyx and unlock amendment</button><p role="status"></p><div class="linkrow"></div></form>' : '')
    if (focus) element.querySelector('button, a')?.focus()
    bind('check-pending', 'click', () => setPending({ focus: true }))
    bind('refresh-record', 'click', () => location.reload())
    bind('recover-pending', 'submit', async e => {
      await recoverPending(new FormData(e.currentTarget).get('hash'))
      await setPending()
    })
    bind('reconcile-amendment', 'submit', async (e, status) => {
      if (!new FormData(e.currentTarget).has('walletChecked')) return
      const legacyDraft = originalDraft && {
        charterId: Number(originalDraft.dataset.submissionCharter),
        specId: Number(originalDraft.dataset.submissionSpec),
        title: originalDraft.elements.namedItem('title').value
      }
      const records = e.currentTarget.querySelector('.linkrow')
      records.replaceChildren()
      const result = await reconcileUnhashedAmendment(legacyDraft)
      if (result.existing) {
        status.textContent = 'Onyx found an amendment with this title from your wallet. Review it before submitting again.'
        records.innerHTML = result.existing.map(pr =>
          link(patchPath({ slug: result.slug }, pr.id), 'Open PR #' + pr.id)).join('')
        return
      }
      element.innerHTML = notice('No matching amendment at Onyx block ' + number(result.height) +
        '. The draft is unlocked. Return to the draft and choose Review signing to start a new request.')
      document.querySelector('#composer button[value="sign"]')?.focus()
    })
  } catch {
    element.innerHTML = notice('Studio could not read the transaction from Onyx. Check again or review Adena activity.') +
      button('check-pending', 'Check transaction again')
    if (focus) element.querySelector('button')?.focus()
    bind('check-pending', 'click', () => setPending({ focus: true }))
  }
}

function showWalletFallback(action, args, send = '') {
  return '<details><summary>Review gnokey command</summary><pre>' + escape(cli(action, args, send)) +
    '</pre><p>This command simulates the reviewed call. Check the current Onyx record and fee in your signer.</p></details>'
}

function chartControl(id, title) {
  return '<details id="' + id + '-chart"><summary>' + escape(title) + '</summary><div id="' + id + '-chart-result" role="status"></div></details>'
}

function bindChart(id, method, recordId, alt) {
  const details = document.getElementById(id + '-chart')
  if (!details) return
  const output = document.getElementById(id + '-chart-result')
  details.addEventListener('toggle', async () => {
    if (!details.open || output.querySelector('img') || output.dataset.loading) return
    output.dataset.loading = 'true'
    output.textContent = 'Reading the chart from Onyx…'
    try {
      const svg = await evalString(method, [recordId])
      const image = document.createElement('img')
      image.alt = alt
      image.className = 'chart'
      const objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      image.src = objectUrl
      image.onload = () => { URL.revokeObjectURL(objectUrl) }
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl)
        output.textContent = 'Chart unavailable. The recorded values remain above.'
      }
      output.replaceChildren(image)
    } catch {
      output.textContent = 'Chart unavailable. The recorded values remain above.'
    } finally {
      delete output.dataset.loading
    }
  })
}

function connectCreateCharter() {
  const form = document.getElementById('create-charter')
  const nameField = form.elements.namedItem('charterName')
  const slugField = form.elements.namedItem('slug')
  let customSlug = false
  nameField.addEventListener('input', () => {
    if (!customSlug) {
      slugField.value = nameField.value.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '')
    }
  })
  slugField.addEventListener('input', () => { customSlug = true })
  bind('check-charter-wallet', 'click', async (_, status) => {
    await account(true)
    status.textContent = 'Adena is connected to Onyx. Check that your wallet has test GNOT for the deposit and fees.'
  }, 'charter-wallet-status')
  bind('create-charter', 'submit', async (e, status) => {
    const fields = new FormData(e.currentTarget)
    const name = fields.get('charterName').trim()
    const slug = fields.get('slug').trim()
    const deposit = integer(fields.get('deposit'), 1000n)
    if (!name || new TextEncoder().encode(name).length > 120) throw new Error('Enter a charter name of up to 120 UTF-8 bytes.')
    if (!charterSlug.test(slug)) throw new Error('Enter a slug with 2–40 lowercase letters, numbers or hyphens. Start and end with a letter or digit.')
    const args = [slug, name, '', charterCadence.halfLife, charterCadence.timelock, charterCadence.spendCapBps]
    const send = deposit + 'ugnot'
    status.innerHTML = showWalletFallback('CreateCharter', args, send)
    await prepare({
      action: 'CreateCharter', args, send, nativePath: '',
      summary: 'Create “' + name + '” on Onyx and deposit ' + number(deposit) + ' ugnot for ' + number(deposit) + ' voting shares.',
      confirmation: { type: 'CharterCreated', authorField: 'creator', attributes: {
        slug, halfLife: charterCadence.halfLife, timelock: charterCadence.timelock
      } },
      preflight: async () => {
        const current = await get('GetOverviewJSON')
        if (current.charters.some(charter => charter.slug === slug)) throw new Error('This charter slug is taken. Choose another slug.')
        return slug
      }
    })
  })
}

function connectCharter(charter) {
  bind('copy-charter', 'click', async (_, status) => {
    const url = new URL(charterPath(charter), location.origin).href
    try {
      await navigator.clipboard.writeText(url)
      status.textContent = 'Charter link copied.'
    } catch {
      status.innerHTML = link(url, 'Open or copy this charter link')
    }
  }, 'share-charter-status')
  bind('member', 'click', async (_, status) => {
    const { address } = await account(true)
    const member = await get('GetMemberJSON', charter.id, address)
    status.innerHTML = facts([['Address', member.address], ['Shares', number(member.shares)],
      ['Allocated', number(member.totalAllocated)], ['Locked', number(member.lockedTimelockShares)],
      ['Claimable patronage', number(member.claimablePatronageUgnot) + ' ugnot']]) +
      (member.claimablePatronageUgnot > 0 ? button('claim', 'Review claim') + '<p id="claim-status" role="status"></p>' +
        showWalletFallback('ClaimPatronage', []) : '')
    bind('claim', 'click', () => prepare({
      action: 'ClaimPatronage', summary: 'Claim the separate patronage balance for the connected address.',
      nativePath: 'charter/' + charter.id, preflight: async signer => {
        const latest = await get('GetMemberJSON', charter.id, signer)
        if (latest.claimablePatronageUgnot <= 0) throw new Error('There is no patronage to claim.')
        return String(latest.claimablePatronageUgnot)
      }
    }), 'claim-status')
  }, 'member-result')
  bind('join', 'submit', async (e, status) => {
    const deposit = integer(new FormData(e.currentTarget).get('deposit'), 1000n)
    let quoted
    try {
      quoted = await get('PreviewJoinJSON', charter.id, deposit)
    } catch (err) {
      if (err.message !== 'The Onyx realm could not return this record.') throw err
      throw new Error('The deployed realm could not provide a guarded share quote. Joining from Studio is unavailable.')
    }
    const shares = BigInt(quoted.shares)
    const nativePath = 'charter/' + charter.id
    status.innerHTML = facts([['Deposit', number(deposit) + ' ugnot'], ['Signed minimum', number(shares) + ' shares']]) +
      showWalletFallback('JoinCharterWithMinimum', [charter.id, shares], deposit + 'ugnot') +
      button('review-join', 'Review guarded join') + '<div id="join-status" role="status"></div>'
    bind('review-join', 'click', () => prepare({
      action: 'JoinCharterWithMinimum', args: [charter.id, shares], send: deposit + 'ugnot', nativePath,
      summary: 'Join ' + charter.name + ' with at least ' + shares + ' shares.',
      preflight: async () => {
        const fresh = await get('PreviewJoinJSON', charter.id, deposit)
        if (BigInt(fresh.shares) !== shares || fresh.totalShares !== quoted.totalShares ||
          fresh.treasuryUgnot !== quoted.treasuryUgnot) throw new Error('The share quote changed. Request a fresh quote.')
        return String(shares)
      }
    }), 'join-status')
  })
  bind('publish', 'submit', async (e, status) => {
    const fields = new FormData(e.currentTarget)
    const [code, title, content, citations] = ['code', 'title', 'content', 'citations'].map(key => String(fields.get(key) || '').trim())
    if (!code || !title || !content || content.split('\n').length > 400) throw new Error('Provide a code, title and up to 400 lines of text.')
    const entries = citations ? citations.split(',').map(value => /^([1-9]\d{0,14}):([1-9]\d{0,3})$/.exec(value.trim())) : []
    if (entries.length > 5 || entries.some(entry => !entry) ||
      new Set(entries.map(entry => entry?.[1])).size !== entries.length ||
      entries.reduce((total, entry) => total + Number(entry?.[2]), 0) > 2000) {
      throw new Error('Use up to five unique upstream specification IDs totaling no more than 2,000 basis points.')
    }
    const args = [charter.id, code, title, content, entries.map(entry => entry[1] + ':' + entry[2]).join(',')]
    status.innerHTML = showWalletFallback('PublishSpec', args)
    await prepare({ action: 'PublishSpec', args, summary: 'Publish ' + code + ' in ' + charter.name + '.',
      confirmation: { type: 'SpecPublished', authorField: 'author', attributes: { charterID: charter.id, code }, path: charterPath(charter) },
      nativePath: 'charter/' + charter.id, preflight: async () => {
        const current = await get('GetCharterJSON', charter.id)
        if (current.specs.some(spec => spec.code === code)) throw new Error('This code is already listed in the charter.')
        await Promise.all(entries.map(entry => get('GetSpecJSON', Number(entry[1]))))
        return String(current.specs.length)
      } })
  })
}

function connectTip(spec) {
  bind('tip', 'submit', async (e, status) => {
    const amount = integer(new FormData(e.currentTarget).get('amount'), 1n) + 'ugnot'
    const nativePath = 'spec/' + spec.id
    status.innerHTML = showWalletFallback('TipSpec', [spec.id], amount) + links(link(native(nativePath), 'Open native specification'))
    await prepare({ action: 'TipSpec', args: [spec.id], send: amount, nativePath,
      summary: 'Send ' + amount + ' in patronage to ' + spec.code + '.',
      preflight: async () => String((await get('GetSpecJSON', spec.id)).version) })
  })
}

function connectAuthority(charter, pr) {
  const nativePath = 'pr/' + pr.id
  bind('refresh-ratification', 'click', () => location.reload())
  bind('stake', 'submit', async (e, status) => {
    const amount = integer(new FormData(e.currentTarget).get('shares'))
    status.innerHTML = showWalletFallback('AllocateStake', [pr.id, amount]) + links(link(native(nativePath), 'Open native amendment'))
    await prepare({
      action: 'AllocateStake', args: [pr.id, amount], summary: 'Set your allocation on PR #' + pr.id + ' to ' + amount + ' shares.',
      nativePath, preflight: signer => allocationCheck(pr.id, charter.id, signer, amount)
    })
  })
  for (const [control, action] of [['queue', 'QueueTimelock'], ['execute', 'ExecutePR']]) {
    bind(control, 'click', async (_, status) => {
      status.innerHTML = showWalletFallback(action, [pr.id]) + links(link(native(nativePath), 'Open native amendment'))
      await prepare({
        action, args: [pr.id], nativePath, summary: control === 'queue' ? 'Queue PR #' + pr.id + ' in the charter’s single timelock.' :
          'Execute PR #' + pr.id + ' after release and enact its verified specification revision' +
          (pr.action.hasAction ? ' and governed action.' : '.'),
        preflight: async () => {
          const [latest, current] = await Promise.all([get('GetPRJSON', pr.id), get('GetCharterJSON', charter.id)])
          const meetsThreshold = latest.passable && latest.withinSpendCap && latest.effectiveConviction >= latest.threshold
          const binds = !latest.action.hasAction || latest.paramBindingValid
          const eligible = control === 'queue'
            ? latest.status === 'ACCUMULATING' && !current.activeTimelockPrId
            : latest.status === 'TIMELOCKED' && current.activeTimelockPrId === latest.id &&
              latest.chainHeight >= latest.timelockEndHeight && latest.effectiveConviction >= latest.queuedThreshold
          if (!eligible || !meetsThreshold || !binds) throw new Error('Current Onyx state does not authorize this action.')
          return [latest.status, latest.specCurrentVersion, latest.threshold, latest.timelockEndHeight, current.activeTimelockPrId].join('/')
        }
      })
    }, 'authority-message')
  }
}

function connectComposer(charter, spec, pr, textOnly = false) {
  const form = document.querySelector('#composer')
  const draftKey = 'marginact-draft/' + charter.id + '/' + spec.id + '/' + spec.version + '/' + (pr?.id ?? (textOnly ? 'text' : 'new'))
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey))
    for (const [name, value] of Object.entries(saved ?? {})) {
      const control = form.elements.namedItem(name)
      if (control && !control.readOnly && typeof value === 'string') control.value = value
    }
  } catch {
    // The open form remains usable if session persistence is unavailable.
  }
  if (!pr) {
    form.dataset.submissionCharter = charter.id
    form.dataset.submissionSpec = spec.id
  }
  const prepared = preparedWalletReview()?.message
  if (!pr && !textOnly && prepared?.func === 'SubmitPatchPR' &&
      prepared.args[0] === String(charter.id) && prepared.args[1] === String(spec.id)) {
    const [, , title, rationale, draft] = prepared.args
    form.elements.namedItem('title').value = title
    form.elements.namedItem('rationale').value = rationale
    form.elements.namedItem('draft').value = draft
  }
  form.addEventListener('input', () => {
    try {
      const editable = [...new FormData(form)].filter(([name]) => !form.elements.namedItem(name).readOnly)
      sessionStorage.setItem(draftKey, JSON.stringify(Object.fromEntries(editable)))
    } catch {
      // Keep the draft in the current form when storage is unavailable.
    }
  })
  bind('composer', 'submit', async (e, status) => {
    const field = new FormData(e.currentTarget)
    const read = name => String(field.get(name) || '')
    const draft = read('draft')
    const actionArgs = textOnly ? ['', '', '', ''] : ['target', 'key', 'old', 'next'].map(read)
    const grant = textOnly ? 0n : pr ? BigInt(pr.requestedUgnot) : integer(read('grant'))
    const weight = textOnly ? 1n : pr ? null : integer(read('weight'), 1n)
    const current = await get('GetSpecJSON', spec.id)
    if (current.version !== spec.version) throw new Error('The canonical revision advanced. Copy your draft before opening the newer revision.')
    const loadPreview = () => get('PreviewDiffJSON', spec.id, draft, ...actionArgs, grant)
    const preview = await loadPreview()
    if (!preview.ok) throw new Error('Onyx could not construct this patch.')
    status.innerHTML = notice(preview.paramBindingMessage) + diff(preview.unifiedDiff) +
      facts([['Edit distance', number(preview.editDistance)], ['Execution threshold', number(preview.threshold)]])
    if (e.submitter?.value !== 'sign') return
    const [target, key] = actionArgs
    const markers = value => value.split('\n').filter(line => /^\s*@param\[/.test(line)).sort()
    if (!target && JSON.stringify(markers(draft)) !== JSON.stringify(markers(current.content))) {
      throw new Error('A prose-only amendment cannot change governed directives.')
    }
    if (target && !preview.canonicalBindingChecked && (target !== targetRealm || !['FeeBps', 'SandboxFeeBps'].includes(key))) {
      throw new Error('The connected realm does not provide a full ownership check for this directive.')
    }
    if (!preview.paramBindingOk || !preview.withinSpendCap || !preview.editDistance) throw new Error('This draft did not pass the Onyx diff and spend checks.')
    const nativePath = pr ? 'pr/' + pr.id : 'spec/' + spec.id
    const action = pr ? 'RebasePR' : 'SubmitPatchPR'
    const args = pr ? [pr.id, draft] : [charter.id, spec.id, read('title'), read('rationale'), draft, grant, weight, ...actionArgs]
    status.insertAdjacentHTML('beforeend', showWalletFallback(action, args))
    await prepare({ action, args, nativePath,
      confirmation: pr ? undefined : { type: 'PatchPRSubmitted', authorField: 'author',
        attributes: { charterID: charter.id, specID: spec.id, requestedUgnot: String(grant),
          ...(textOnly ? { tier: 'EDITORIAL' } : {}) }, path: charterPath(charter) },
      summary: pr ? 'Rebase PR #' + pr.id + ' on v' + spec.version + ' and clear its previous support.' :
        'Submit the reviewed changes to ' + spec.code + ' v' + spec.version +
        (textOnly ? ' with no governed target and a 0 ugnot grant.' : ' for governance.'),
      preflight: async signer => {
        const nextSpec = await get('GetSpecJSON', spec.id)
        const next = await loadPreview()
        if (nextSpec.version !== spec.version || !next.ok || !next.paramBindingOk || !next.withinSpendCap ||
          next.canonicalBindingChecked !== preview.canonicalBindingChecked ||
          next.unifiedDiff !== preview.unifiedDiff || next.threshold !== preview.threshold) throw new Error('The diff or authority changed. Preview the amendment again.')
        if (pr) {
          const latest = await get('GetPRJSON', pr.id)
          if (latest.author !== signer || latest.status !== 'NEEDS_REBASE') throw new Error('The author can rebase only when Onyx requires a rebase.')
        }
        return String(nextSpec.version) + '/' + next.threshold
      }
    })
  })
}

function connectExit(charter, pr) {
  bind('exit', 'submit', async (e, status) => {
    const burn = integer(new FormData(e.currentTarget).get('shares'), 1n)
    const wallet = await account(true)
    const readExit = signer => Promise.all([
      get('GetMemberJSON', charter.id, signer), get('PreviewRagequitJSON', charter.id, burn)
    ])
    const [member, quote] = await readExit(wallet.address)
    const withdrawable = BigInt(member.maxRagequittableShares)
    const eligible = quote.valid && burn <= withdrawable
    status.innerHTML = facts([['Wallet', wallet.address], ['Shares owned', number(member.shares)],
      ['Locked in timelock', number(member.lockedTimelockShares)], ['Withdrawable shares', number(withdrawable)],
      ...(!eligible ? [] : [['Shares burned', number(burn)], ['Estimated payout', number(quote.payoutUgnot) + ' ugnot'],
        ['Treasury after exit', number(quote.postTreasuryUgnot) + ' ugnot'], ['Active proposal', quote.activeTimelockPrId || 'None'],
        ['Would veto active proposal', quote.wouldAutoVeto ? 'Yes' : 'No']])]) +
      (eligible ? '' : notice(burn > withdrawable
        ? 'This wallet can withdraw up to ' + number(withdrawable) + ' shares. Enter a lower amount to continue.'
        : 'This share burn cannot be quoted against the current treasury.'))
    if (!eligible || e.submitter?.value !== 'sign') return

    await prepare({ action: 'Ragequit', args: [charter.id, burn], nativePath: 'pr/' + pr.id,
      summary: 'Burn ' + number(burn) + ' of ' + number(withdrawable) + ' withdrawable shares. Estimated payout: ' +
        number(quote.payoutUgnot) + ' ugnot.',
      preflight: async signer => {
        if (signer !== wallet.address) throw new Error('The wallet changed. Request a fresh quote.')
        const [latestMember, latest] = await readExit(signer)
        if (burn > BigInt(latestMember.maxRagequittableShares)) {
          throw new Error('This wallet now has only ' + number(latestMember.maxRagequittableShares) + ' withdrawable shares.')
        }
        const same = ['payoutUgnot', 'postTreasuryUgnot', 'activeTimelockPrId', 'wouldAutoVeto', 'preTotalShares']
          .every(key => quote[key] === latest[key])
        if (!latest.valid || !same || member.shares !== latestMember.shares ||
            member.maxRagequittableShares !== latestMember.maxRagequittableShares) {
          throw new Error('The Onyx quote changed. Request a fresh quote.')
        }
        return [latest.payoutUgnot, latestMember.shares, latestMember.maxRagequittableShares].join('/')
      }
    })
  }, 'exit-quote')
}

async function loadRoute(locationRoute) {
  if (locationRoute.create) {
    main.innerHTML = createCharterView()
    connectCreateCharter()
    return
  }
  const overview = await get('GetOverviewJSON')
  if (!locationRoute.slug) {
    main.innerHTML = registry(overview)
    return
  }
  const item = overview.charters.find(charter => charter.slug === locationRoute.slug)
  if (!item) throw new Error('This charter does not exist on the connected Onyx realm.')
  const { kind, id, view } = locationRoute
  const charter = await get('GetCharterJSON', item.id)
  const nativePath = !kind ? 'charter/' + charter.id : kind === 'specs' ? 'spec/' + id : 'pr/' + id
  document.querySelector('#gnoweb').href = native(nativePath)
  if (!kind) {
    main.innerHTML = charterView(charter)
    connectCharter(charter)
  } else if (kind === 'specs') {
    const spec = await get('GetSpecJSON', id)
    if (spec.charterId !== charter.id) throw new Error('This specification belongs to a different charter.')
    if (view === 'amend') {
      const textOnly = new URLSearchParams(location.search).get('intent') === 'text'
      main.innerHTML = composer(charter, spec, undefined, textOnly)
      connectComposer(charter, spec, undefined, textOnly)
    } else {
      const version = view ? Number(view.split('/')[1]) : undefined
      if (version > spec.version) throw new Error('This revision does not exist.')
      const rendered = version && version !== spec.version ? await renderNative(nativePath + '/v/' + version) : ''
      main.innerHTML = specView(charter, spec, version, rendered)
      connectTip(spec)
      bindChart('lineage', 'PreviewLineageSVG', spec.id, 'Lineage of ' + spec.code + '. The revision list and attribution give a text alternative.')
    }
  } else {
    const pr = await get('GetPRJSON', id)
    if (pr.charterId !== charter.id) throw new Error('This amendment belongs to a different charter.')
    if (view === 'exit') {
      main.innerHTML = exitView(charter, pr)
      connectExit(charter, pr)
    } else if (view === 'rebase') {
      const spec = await get('GetSpecJSON', pr.specId)
      main.innerHTML = composer(charter, spec, pr)
      connectComposer(charter, spec, pr)
    } else {
      const tx = view === 'receipt' ? new URLSearchParams(location.search).get('tx') : null
      const indexedHash = /^[0-9a-f]{64}$/.test(tx) ? tx : undefined
      const [result, queue] = await Promise.all([
        pr.status === 'EXECUTED' ? receipt(pr, indexedHash).catch(() => null) : null,
        view !== 'receipt' && pr.timelockStartHeight > 0 ? queueReceipt(pr).catch(() => null) : null
      ])
      if (view === 'receipt') {
        const grantSplit = result ? await executedGrantSplit(pr, result).catch(() => null) : null
        receiptView(charter, pr, result, grantSplit)
      } else {
        main.innerHTML = patchView(charter, pr, result, queue)
        connectAuthority(charter, pr)
        bindChart('conviction', 'PreviewConvictionSVG', pr.id, 'On-chain conviction trajectory. The ratification record lists the threshold and observed values.')
      }
      announceReceipt(result)
    }
  }
}

async function load() {
  const locationRoute = route()
  const { charter, proposal, hash } = recordedAmendment
  if (locationRoute.slug === charter.slug && locationRoute.kind === 'patches' &&
      locationRoute.id === proposal.id && locationRoute.view === 'receipt') {
    document.querySelector('#gnoweb').href = native('pr/' + proposal.id)
    const result = await receipt(proposal, hash).catch(() => null)
    receiptView(charter, proposal, result)
    announceReceipt(result)
  } else {
    await loadRoute(locationRoute)
  }
  document.querySelector('#retry-receipt')?.addEventListener('click', () => location.reload())
  document.title = (main.querySelector('h1')?.textContent || 'Charters') + ' · Marginact Studio'
  main.insertAdjacentHTML('beforeend', '<section id="pending" aria-label="Transaction status" aria-live="polite"></section>')
  void setPending()
  if (/^#[a-zA-Z0-9_-]+$/.test(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView()
}

load().catch(error => {
  main.innerHTML = headline('Onyx read', 'Record unavailable', error.message) +
    '<button id="retry">Retry</button>' + links(link('/', 'Return to charters'), link(native(), 'Open native Onyx'))
  document.querySelector('#retry').onclick = () => location.reload()
}).finally(() => main.setAttribute('aria-busy', 'false'))
