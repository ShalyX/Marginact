# Marginact Studio

Run from this directory with Node 22 or newer.

```sh
npm run build
npm run preview
```

Open [Studio](http://127.0.0.1:4173/) or [Sandbox amendment PR #1](http://127.0.0.1:4173/charters/tavern-sandbox/patches/1). Use `npm run dev` to serve source files while making changes. The preview server binds to loopback. A deployment serving `dist/` needs a fallback to `index.html` for Studio routes.

Charter, specification, amendment, and preview data come from Onyx ABCI. The receipt view looks up transactions in the recorded execution block and matches the governor and target events before showing both changes. The UI shows the native Onyx record alongside Studio routes.

Reading requires no wallet. Action review uses Adena on `onyx-1`, and a separate wallet confirmation authorizes the transaction. The guarded join checks for a deployed share quote before it offers signing. Studio keeps an interrupted request pending for review instead of sending it again.

## Create a charter and enact a text amendment

1. Install [Adena](https://docs.gno.land/users/third-party-wallets/), select **Onyx** (`onyx-1`), and get test GNOT from the [faucet](https://faucet.gno.land/). Each signer needs enough for their charter deposit, transaction fees and any applicable storage deposit.
2. Open Studio and choose **Create charter**. Review its slug, voting cadence and starting deposit. After the signed transaction is indexed and verified, Studio opens the charter. Copy its link for your teammate, who can join and review their share quote.
3. Publish a specification. From its canonical revision, choose **Draft text amendment**. Review the diff and sign. This route requests **0 ugnot** from the treasury and sends no governed target.
4. Have a member allocate shares to the amendment. Use **Refresh Onyx status** while support accumulates. Once the threshold is met, queue the amendment and wait for its release block before reviewing execution.
5. After Onyx indexes execution, refresh the proposal and open its receipt. Share the enacted revision and indexed receipt with readers. Both are available without a wallet.
