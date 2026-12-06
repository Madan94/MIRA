<img src="docs/media/mira-logo-transparent.png" alt="MIRA logo" width="120" />

# MIRA

**Intelligence that acquires what it lacks.**

Which training data is worth buying? MIRA finds the class a model struggles with, tests a seller’s data against that weakness, and shows the buyer what improved before they spend a sat.

**Model Improvement and Resource Acquisition** · Built for ETHGlobal Agentic Markets · Powered by Tachi Signet

**[Live Demo](https://mira-agentic-markets.vercel.app/)** · **[Demo Video](https://drive.google.com/file/d/1Bv4Bwv3LYWd5UdTE-R2LfBvx2NF6tYIj/view?usp=sharing)**

[Hosted workspace](https://mira-agentic-markets.vercel.app/workspace) · [Run locally](#run-locally) · [Architecture](#architecture) · [Walk through a purchase](#walk-through-a-purchase)

![MIRA cover illustrating diagnosis, discovery, purchase, retraining, evaluation, and settlement on Tachi](docs/media/mira-cover.png)

## The problem with buying more data

Imagine a factory using a camera to inspect metal parts. Its classifier catches common surface defects but misses hairline cracks. A vendor offers a thousand more inspection images. How many actually contain the cracks the model misses? Will training on them help without making the model worse at spotting other defects?

![Visual inspection of a machined part with a rare crack highlighted](docs/screenshots/02-factory-inspection.png)

MIRA makes that purchase decision measurable. The buyer sets a budget, a target recall, a minimum improvement, and a tolerance for any drop in overall accuracy. MIRA compares a candidate trained with the offered samples against the baseline on held-out data. A passing result lets the buyer review the evidence and authorize payment.

### What the demo measures

The runnable experiment uses handwritten digits as a small, reproducible stand-in for defect images. In the included benchmark, the classifier was **90.48% accurate** on the diagnosis split, yet it recognized only **6 of 27 eights**. Signal Labs offered 20 labeled eights for 64 sats.

| Question | Result |
| --- | --- |
| Did the candidate meet the buyer’s target on the acceptance split? | 88.46% recall on eights against an 80% target |
| How many eights did the original model recognize on a separate final test? | 5 of 26 (19.23%) |
| How many did it recognize after training with the pack? | 24 of the same 26 (92.31%) |

![Held-out comparison of digit-eight predictions before and after retraining](docs/screenshots/04-benchmark-results.png)

The landing page displays this saved benchmark. Each workspace order generates its own evaluation and records its own payment evidence. Atlas Data and Signal Labs are project-operated sellers with separate keys and sample pools. [Benchmark record](web/benchmark-example.json) · [Digits dataset](https://scikit-learn.org/stable/modules/generated/sklearn.datasets.load_digits.html)

## Architecture

```mermaid
flowchart TD
    UI["Buyer · React workspace"] -->|"Set budget and quality targets"| API["Node.js checkout"]
    API -->|"Diagnose weakest class"| ML["Python · scikit-learn SVM"]
    API -->|"Collect signed offers"| P["Atlas Data and Signal Labs"]
    P -->|"Quote and dataset digest"| API
    API -->|"Evaluate selected pack"| ML
    ML -->|"Held-out scores"| G{"Passes buyer policy?"}
    G -->|"No"| REVIEW["Review another offer"]
    G -->|"Yes"| APPROVE["Buyer reviews result and opens request"]
    APPROVE -->|"Provider signs"| REQ["Tachi Signet · payment request"]
    REQ -->|"Buyer signs in TAURUS"| PAID["Native Signet settlement"]
    PAID -->|"Verify payer, amount and transaction hash"| API
    API -->|"After confirmation and digest check"| DOWNLOAD["Download training pack"]
```

Training data and evaluation stay on the application backend. Tachi records the provider’s request and the buyer’s payment. The order connects the two through signed quote terms and the dataset digest.

![MIRA architecture from model diagnosis and offer evaluation to Tachi Signet settlement](docs/screenshots/03-purchase-architecture.png)

### How MIRA uses Tachi

| Component | Role in a purchase |
| --- | --- |
| [Signet SDK and RPC](server/signet-chain.ts) | Checks the network and queries spendable virtual transaction outputs (VTXOs). The backend uses the official Signet RPC. |
| [Provider identities](server/keys.ts) | Each seller signs its offer and opens its Signet payment request. MIRA also has a dedicated test buyer for orders created without TAURUS. |
| [TAURUS wallet](web/taurus.tsx) | Connects the Signet account and asks the extension to sign the quoted payment. |
| [Native checkout](server/native-payment.ts) | Binds the order and quote in the request memo. Verifies and broadcasts the signed TAURUS payment using Taurus Vault Core. |
| [Confirmation and delivery](server/checkout.ts) | Checks the settled request against the order’s buyer, payment hash, and amount. The download endpoint verifies that the file matches the agreed digest. |

### Signet deployment and transaction evidence

The hosted checkout uses native Tachi Signet payment requests. The MIRA [Solidity escrow](contracts/Mira.sol) runs in the [local EVM test harness](tests/procurement.test.ts) for reservation, payout, and refund experiments. There is no MIRA contract address on Signet for the hosted checkout.

The recorded walkthrough uses a simulated TAURUS approval and settlement, so it has no confirmed TachiScan receipts. For a live purchase, the workspace’s **Transactions** tab links the provider’s payment request and the buyer’s payment to their TachiScan records. The backend verifies the payer, amount, and transaction hash before unlocking the training pack.

The Tachi prize requires a smart contract deployed on Tachi Signet, its contract address, and TachiScan links to successful transactions. MIRA’s current hosted deployment does not meet this requirement. [ETHGlobal Tachi prize rules](https://ethglobal.com/events/agenticmarkets/prizes#tachi)

To run the escrow demo on Signet, use `pnpm signet:accounts` to list the dedicated test signers. Fund their Tachi public keys with spendable VTXOs via **Send → Tachi** in TAURUS, then check the balances with `pnpm signet:doctor`. Run `pnpm signet:escrow-demo --broadcast` to deploy the contracts and attempt the benchmark order using test MIRA tokens for escrow and Signet sats for fees. A completed run prints the contract addresses, payout, and TachiScan transaction links.

## Run locally

Use Node.js 22.16 or later, pnpm 12.26.0, and Python 3.11 or 3.12. The commands below use Python 3.12 and a macOS or Linux shell.

```sh
git clone https://github.com/Madan94/MIRA.git
cd MIRA
pnpm install --frozen-lockfile
python3.12 -m venv .venv
.venv/bin/python -m pip install -r ml/requirements.txt
pnpm signet:accounts
pnpm dev
```

Open the [landing page](http://127.0.0.1:8787/) or the [workspace](http://127.0.0.1:8787/workspace). Account setup creates dedicated test keys and prints their public addresses. Diagnosis and pack evaluation can run before you fund the accounts.

The defaults work without an environment file or an OpenAI key. To change the loopback port or Python interpreter, copy [.env.example](.env.example) to `.env` and set `MIRA_PORT` or `MIRA_PYTHON`. Orders, datasets, private keys, and signed transaction journals live in the Git-ignored `.mira/` directory. Keep it local and preserve it when restarting the app. [Key custody and recovery](docs/SECURITY.md)

## Walk through a purchase

1. In **Overview**, choose **Connect TAURUS** and approve the connection in your Signet extension. The connected account becomes the buyer when you create a new order.
2. Choose **New order → Analyze classifier**. Under **Providers**, compare the signed offers.

   ![Signed Atlas Data and Signal Labs offers with sample counts and prices in sats](docs/screenshots/05-provider-offers.png)

3. Choose **Evaluate offer** and review the held-out model results.

   ![Workspace model metrics and results for a training pack evaluation](docs/screenshots/06-model-evaluation.png)

4. Open **Signet wallets and funding** and choose **Check spendable balances**. The buyer needs the quoted price plus a 1-sat fee in Tachi VTXOs. The selected seller needs at least 2 sats to open a request. Copy the seller’s Tachi key to fund it via **Send → Tachi** in TAURUS. [Tachi funding guide](https://docs.tachibtc.com/vtxo-quickstart/)
5. Choose **Open request**, then **Check confirmation**. Once the provider’s request is confirmed, choose **Pay with TAURUS** and approve the amount and fee in the extension. [Tachi payment requests](https://docs.tachibtc.com/vault/payment-requests/)
6. Choose **Check confirmation** again to unlock **Download training pack**. Open **Transactions** for the TAURUS buyer key and the request and payment links in TachiScan.

If a broadcast response is lost, reopen the same order and check confirmation. MIRA journals the signed bytes before sending. **Resend signed transaction** submits those same bytes with the same hash.

The walkthrough covers the factory inspection problem, the model evaluation, and a simulated TAURUS approval and settlement. [Download the 2:30 walkthrough](docs/media/MIRA-Tachi-Walkthrough-720p-Simran.mp4)

## Development and verification

| Command | What it checks or runs |
| --- | --- |
| `pnpm typecheck` | TypeScript across the project |
| `pnpm test` | Local model procurement, escrow authorization and refunds, and Signet journal recovery with a simulated RPC |
| `pnpm build` | Bundles the React frontend into `dist/` |
| `pnpm start` | Serves the built frontend and API on loopback |
| `pnpm signet:doctor` | Checks the Signet connection and reports account balances |
| `pnpm contracts:compile` | Compiles the experimental Solidity contracts for Cancun |

For implementation details, start with the [workspace](web/workspace.tsx), [HTTP API](server/main.ts), and [ML experiment](ml/experiment.py). The [AI use and attribution notes](docs/AI_USAGE.md) document the build process.

## Hosted workspace

Open the [public workspace](https://mira-agentic-markets.vercel.app/workspace) to create orders, evaluate offers, check wallet balances, and authorize Signet checkout. The [benchmark demo](https://mira-agentic-markets.vercel.app/demo) is available to visitors without signing in.

![MIRA landing page with a preview of the Tachi Signet purchase workflow](docs/screenshots/01-mira-landing.png)

A secure browser cookie identifies each visitor’s orders and dedicated Signet test wallets. The Vercel Function routes checkout operations to that visitor’s directory in a private, resumable Vercel Sandbox. Clearing site data removes access to those wallets. It runs the same Node checkout and Python evaluator as the local application. A Vercel Drive persists orders, training packs, journaled transactions, and dedicated hosted Signet identities across restarts. Fund the hosted addresses shown in **Signet wallets and funding** before authorizing a purchase.

### Maintain the deployment

1. Link the repository to the Vercel project and run `vercel env pull .env.local` to obtain its development OIDC credentials.
2. Run `pnpm install --frozen-lockfile` and `node --env-file=.env.local scripts/provision-host.mjs` from the repository root. This installs the pinned backend dependencies, checks the worker, and activates the release. Repeat after backend changes. Existing wallets and orders stay on the drive.
3. Deploy with `vercel deploy --prod`. The public workspace opens without a password.

**Connect wallet** in the Xverse panel shows its Bitcoin Signet address and confirmed Bitcoin balance. **Connect TAURUS** signs native Tachi purchases for new orders. **Signet wallets and funding** shows the buyer and this browser’s provider wallets.
