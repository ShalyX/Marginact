# Marginact

Marginact is a Gno.land governance protocol for living specifications. A protocol team can publish its rules, propose a reviewable text amendment, build support over time and ratify it on-chain. When a proposal changes a governed parameter, Marginact checks that the written edit authorizes that exact contract action. One transaction can advance the specification and update the parameter, with a receipt that connects both results.

Two charters run on Onyx Testnet. Onyx Core uses the longer governance cadence, and Tavern Sandbox gives reviewers a faster way to see the workflow. Read both in the [native Onyx registry](https://onyx.testnets.gno.land/r/g1gd99p6w5y6ydj5wajt5pn3rvgc0ec0j7c67fkc/colophon) or in Studio. The native realm retains the deployed name `colophon`.

## What contributors can do

1. **Read or join a charter.** Anyone can inspect a charter’s specifications, amendments, revision history and treasury. Contributors can join with a Testnet deposit after reviewing a share quote and setting the minimum shares they will accept.
2. **Write and review an amendment.** Publish a Markdown specification or propose changes through the Myers diff composer. A proposal can edit prose or bind a managed directive to one target realm, parameter, old value and new value. Each governed parameter has one authoritative charter and specification. The governor checks that binding at submission and execution.
3. **Build support and handle concurrent edits.** Members allocate shares to amendments. With conviction voting, support accumulates over blocks, and the threshold accounts for risk and treasury spend. A provably independent edit can carry its support forward. An overlapping or ambiguous edit requires the author to rebase, which clears the old support. The amendment needs fresh allocations and a new timelock.
4. **Protect the exit window.** Each charter queues one amendment at a time. Shares backing it are locked during the timelock. Eligible dissenters can redeem their share of the governance treasury. Execution checks that support and the proposed spend still qualify after exits, using the original approval floor.
5. **Enact and trace the result.** Once eligible, an executable amendment advances the canonical document and calls the governed realm in the same Gno transaction. The receipt shows the resulting revision, contract state change and provenance.
6. **Credit contributors and cited work.** Specifications track co-authors and can cite earlier specifications. Tips and applicable execution grants credit contributor and direct citation shares in a separate claim ledger. Recipients can claim those balances independently of governance treasury redemptions.

Studio supports wallet-free reads, draft previews and exact receipt inspection through Onyx ABCI. Contributors use Adena on Onyx Testnet to sign supported actions. The native Gno interface provides charter, specification and amendment pages, revision lineage, conviction charts and transaction handoff.

## Try the proof without a wallet

The shortest example is **Tavern Sandbox PR #1**. At Onyx block **1,607,795**, one successful transaction advanced RFC-003 from v1 to v2 and lowered the sandbox fee from **2.5% to 1.5%** (250 to 150 basis points).

- Open the [indexed receipt](https://rpc.onyx.testnets.gno.land/tx?hash=0xd9478646317b7d6b7ea49a26aa4acd16dc02446c3c3ea5a9c87d0605c445f390). `PRExecuted` and `GovernedParamUpdated` both identify charter 2, specification 3 and PR 1.
- Read the [native amendment](https://onyx.testnets.gno.land/r/g1gd99p6w5y6ydj5wajt5pn3rvgc0ec0j7c67fkc/colophon:pr/1), compare the [base revision](https://onyx.testnets.gno.land/r/g1gd99p6w5y6ydj5wajt5pn3rvgc0ec0j7c67fkc/colophon:spec/3/v/1) and [enacted revision](https://onyx.testnets.gno.land/r/g1gd99p6w5y6ydj5wajt5pn3rvgc0ec0j7c67fkc/colophon:spec/3/v/2), then find PR #1 in the [target’s receipt history](https://onyx.testnets.gno.land/r/g1gd99p6w5y6ydj5wajt5pn3rvgc0ec0j7c67fkc/colophon_target).

Separate indexed records show [the timelock opening and a minority exit](https://rpc.onyx.testnets.gno.land/tx?hash=0x4949b476a8549eaa2974fba2073d6ce63e6cbd3a3a83c0b342291a5811f9f08f), [PR #2 submitted through Adena](https://rpc.onyx.testnets.gno.land/tx?hash=0x0d6a91d0daf17765a3e5c392fa3ac4389b898c4c24b14d4f3156f78d2c6db0a2), [independent and overlapping proposals treated differently](https://rpc.onyx.testnets.gno.land/tx?hash=0x38285d6de11f593b5885031e4d238093cb124656ad0a15002045f3c7ec1b208b), and [a specification tip and author claim](https://rpc.onyx.testnets.gno.land/tx?hash=0x9c5a706c12796726f4844928caacde54ce7b4a45e97b4cf59a63590abdc32b40) with [the upstream citation claim](https://rpc.onyx.testnets.gno.land/tx?hash=0x66930c6a5555df178723aa0221bd455d7c7307271f268f8d7605b16b89061d6e).

## Repository map

| Component | Responsibility |
| --- | --- |
| [`gno/p/diff`](gno/p/diff/diff.gno) | Reusable pure-Gno Myers diff and context-anchored patch application. |
| [`gno/p/conviction`](gno/p/conviction/conviction.gno) | Reusable fixed-point conviction, threshold and pro-rata redemption arithmetic. |
| [`gno/r/colophon`](gno/r/colophon/) | Charter and specification registry, proposal validation, rebase rules, voting, timelock, treasury and patronage. Native pages and read queries live here too. |
| [`gno/r/colophon_target`](gno/r/colophon_target/target.gno) | Companion realm that enforces parameter ownership and records which authorized amendment changed each value through Gno’s cross-realm call. |
| [`web/`](web/README.md) | Onyx-connected Studio, Adena action review and the wallet-free proof page with the captioned film. |

## Run Studio locally

From the repository root, use Node.js 22 or newer.

```sh
npm --prefix web run build
npm --prefix web run preview
```

Open [Studio](http://127.0.0.1:4173/) to browse both charters and try the amendment composer or a read-only minority-exit preview. The [proof page](http://127.0.0.1:4173/proof) has the 59.8-second captioned demo and the direct Studio receipt link. The [governance proof section](http://127.0.0.1:4173/proof#governance) names the events to look for in the additional records. If Studio cannot verify the recorded receipt, choose **Retry Studio receipt** or **Verify the indexed Onyx receipt**.

For the pure-Gno engine suites, run with the Gno CLI from the repository root.

```sh
cd gno
gno test ./p/diff ./p/conviction
```

## Connect your own realm

Use the [one-parameter Onyx integration guide](examples/one-parameter/README.md) to govern a parameter in your own realm with a zero-grant amendment.

## Verification scope

The Onyx release evidence covers proposal submission, execution, an overlapping proposal flagged for rebase, minority exit and patronage claims. The full renewed-consent sequence, populated native pagination, successful nonzero grant accounting and late rollback ran on a disposable chain with matching contract sources. The focused suites and signed release fixture passed. The broad legacy governor and target package suites still report caller-context and cross-realm panic recovery failures.

Studio bundles font notices for [Crimson Pro](web/assets/CrimsonPro-OFL.txt), [IBM Plex Mono](web/assets/IBMPlexMono-OFL.txt) and [Instrument Sans](web/assets/InstrumentSans-OFL.txt).

