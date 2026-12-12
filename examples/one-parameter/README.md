# Govern one parameter in your realm on Onyx

The example gives one Marginact charter and specification authority over `MaxBatchSize`, an integer from 1 to 100. The first proposal changes it from **10 to 12** with a **0 ugnot treasury grant**. The integrating realm can read `MaxBatchSize()` when enforcing its own batch limit.

Use `onyx-1`, funded test wallets, and a namespace your deployer controls. Creation and joins deposit test GNOT for voting shares. Deployment and transactions can charge the signing wallet fees and storage deposits. The amendment itself pays no grant. [Gno testnet setup](https://docs.gno.land/builders/getting-started/)

## 1. Create a charter and publish the initial specification

Create and fund a charter in Studio. Publish a specification that has exactly one directive for the parameter.

```text
@param[MaxBatchSize] = 10
```

Record the numeric charter and specification IDs from their on-chain records. Keep the published value at 10 until the adapter is registered. A teammate can join and acquire shares before the first amendment.

## 2. Install and register the adapter

Copy the two example source files into a new realm. Set the module path in `gnomod.toml` and `targetPath` in `parameter.gno` to the same path in your namespace. Fill in the two numeric IDs. For this Onyx run, keep the governor import and `governorPath` as provided. In an existing realm, integrate the adapter with the actual state and have application logic read that value. Remove any other setter for that parameter if Marginact is meant to have exclusive authority.

Review the configuration before deploying. Anyone can request registration of the exact charter and specification fixed in the code. Callers cannot change that pair. Registration and binding happen in one transaction, and a failed binding also rolls back registration. Choose the authoritative specification before deploying because this template has no rebind operation.

The commands below use Bash and `gnokey`. Set `TARGET` to your configured package path and `KEY` to your local Onyx deployer key name. Supply gas and storage limits for both calls. Run each with `-simulate only` before signing and broadcasting, then review the result and adjust the limits as needed.

```bash
RPC=https://rpc.onyx.testnets.gno.land
CHAIN=onyx-1
TARGET=gno.land/r/YOUR_NAMESPACE/marginact_parameter
KEY=YOUR_TESTNET_KEY
PKG_DIR=./my-parameter-realm

gnokey maketx addpkg -remote "$RPC" -chainid "$CHAIN" \
  -pkgpath "$TARGET" -pkgdir "$PKG_DIR" \
  -gas-wanted "$DEPLOY_GAS" -gas-fee "$DEPLOY_FEE" -max-deposit "$DEPLOY_STORAGE" "$KEY"

gnokey maketx call -remote "$RPC" -chainid "$CHAIN" \
  -pkgpath "$TARGET" -func RegisterWithMarginact \
  -gas-wanted "$REGISTER_GAS" -gas-fee "$REGISTER_FEE" -max-deposit "$REGISTER_STORAGE" "$KEY"
```

Confirm the indexed registration transaction contains `TargetRegistered` from the governor with your realm path. Read the current value directly with `gnokey query vm/qeval -remote "$RPC" -data "$TARGET.MaxBatchSize()"`. It should be 10. A successful registration means the governor found the corresponding canonical directive and checked that its value matches the realm.

## 3. Propose, support and enact the change

1. Open the specification in Studio and choose **Draft amendment**, the composer with governed-action fields. Replace the directive with `@param[MaxBatchSize] = 12`.
2. In **Governed action**, enter your exact target realm path, parameter key `MaxBatchSize`, expected old value `10`, and proposed value `12`. Set **Requested grant** to **0 ugnot**. Review the diff, binding and wallet payload before signing.
3. Have a member allocate shares. Wait for the on-chain threshold, queue the amendment, and wait until the timelock release. Read the charter treasury before execution and note the block. Execute the amendment once it is eligible.
4. Match the indexed `PRExecuted` event from the governor and `GovernedParamUpdated` from your realm in the same transaction. Confirm the charter, specification, proposal and enacted revision IDs match. Check `grantUgnot=0`, `MaxBatchSize` moved from 10 to 12, and the charter treasury balance is unchanged across execution. Read your realm value again and open the enacted specification revision.

The zero grant is a proposal setting. The adapter receives the authorized parameter change and has no payout path of its own. If the realm's live value or the canonical directive changes while a proposal is pending, stop and use the current values for a fresh review.
