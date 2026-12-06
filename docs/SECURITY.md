# MIRA security note

## Local signing and Signet payments

The local workspace binds to loopback. Test signing identities use separate keys stored in `.mira/signet/accounts.json` with mode `0600`. The operator with access to this file controls the buyer and both project-operated sellers. The keys are dedicated to Signet. Keep them local.

Opening a provider payment request and paying it are separate user actions. The backend validates the signed quote, the selected provider, and the agreed amount. It reads the on-chain request before payment and checks the request ID, payee, amount, and order memo. Native Signet VTXOs pay the provider and transaction fees. The browser exposes public wallet addresses and transaction identifiers.

## Confirmation and artifacts

MIRA saves the signed transaction and its hash before broadcast. If the response is lost, the operator can check confirmation or resend those same bytes. Checkout completes when the confirmed request identifies the order’s payment hash, expected buyer, and exact amount. The download endpoint verifies the delivered file against the signed dataset digest.

Training and evaluation run off-chain. The two providers supply disjoint sample pools from the same public digit dataset. The benchmark computes recall and accuracy on held-out data, and the order stores the quote, policy, dataset, and evaluation commitments.


## Hosted operator access

The Vercel workspace uses a dedicated operator password and eight-hour signed sessions carried in secure, HTTP-only, same-site cookies. Every order, wallet, transaction, and download endpoint requires a valid session. The gateway checks the origin and JSON content type for each browser mutation and dispatches allowlisted checkout operations through the project’s Sandbox SDK.

The private checkout sandbox exposes no HTTP port. A kernel file lock serializes worker commands within its session. The dedicated drive stores the hosted Signet keys, artifacts, and transaction journals under `/mnt/mira/state`. The local and hosted installations have independent identities. Anyone with operator access can authorize Signet payments from the hosted buyer.
