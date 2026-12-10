# Marginact Studio

Run from this directory with Node 22 or newer.

```sh
npm run build
npm run preview
```

Open [Studio](http://127.0.0.1:4173/) or [Sandbox amendment PR #1](http://127.0.0.1:4173/charters/tavern-sandbox/patches/1). Use `npm run dev` to serve source files while making changes. The preview server binds to loopback. A deployment serving `dist/` needs a fallback to `index.html` for Studio routes.

Charter, specification, amendment, and preview data come from Onyx ABCI. The receipt view looks up transactions in the recorded execution block and matches the governor and target events before showing both changes. The UI shows the native Onyx record alongside Studio routes.

Reading requires no wallet. Action review uses Adena on `onyx-1`, and a separate wallet confirmation authorizes the transaction. The guarded join checks for a deployed share quote before it offers signing. Studio keeps an interrupted request pending for review instead of sending it again.
