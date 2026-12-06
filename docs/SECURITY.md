# MIRA security note

## Local signing and Signet payments

The local workspace binds to loopback. Test signing identities use separate keys stored in `.mira/signet/accounts.json` with mode `0600`. The operator with access to this file controls the buyer and both project-operated sellers. The keys are dedicated to Signet. Keep them local.

Opening a provider payment request and paying it are separate user actions. The backend validates the signed quote, the selected provider, and the agreed amount. It reads the on-chain request before payment and checks the request ID, payee, amount, and order memo. Native Signet VTXOs pay the provider and transaction fees. The browser exposes public wallet addresses and transaction identifiers.

## Confirmation and artifacts

MIRA saves the signed transaction and its hash before broadcast. If the response is lost, the operator can check confirmation or resend those same bytes. Checkout completes when the confirmed request identifies the order’s payment hash, expected buyer, and exact amount. The download endpoint verifies the delivered file against the signed dataset digest.

Training and evaluation run off-chain. The two providers supply disjoint sample pools from the same public digit dataset. The benchmark computes recall and accuracy on held-out data, and the order stores the quote, policy, dataset, and evaluation commitments.


## Public hosted workspace

Each browser receives a random 256-bit capability in a secure, HTTP-only, same-site cookie. Its hash selects an isolated visitor directory on the private drive. The server derives that directory from the cookie for every order, wallet, transaction, and download request. Losing the cookie loses access to that visitor's hosted wallets. The gateway checks origin and JSON content type for browser mutations. Earlier operator cookies cannot select the previous shared signing directory.

The checkout sandbox exposes no HTTP port. The worker serializes commands using a kernel file lock in each visitor workspace. Signed transaction journals and hosted Signet keys stay on the drive. Connecting Xverse shares its selected Bitcoin Signet address and reads its balance. Tachi checkout continues to use dedicated hosted signers with separate provider-request and buyer-payment approvals.
