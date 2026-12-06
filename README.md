# MIRA

**Intelligence that acquires what it lacks.**

Which training data is worth buying? MIRA finds the class a model struggles with, tests a seller’s data against that weakness, and shows the buyer what improved before they spend a sat.

**Model Improvement and Resource Acquisition** · Built for ETHGlobal Agentic Markets · Powered by Tachi Signet

[Hosted workspace](https://mira-agentic-markets.vercel.app/workspace) · [Run locally](#run-locally) · [Architecture](#architecture) · [Walk through a purchase](#walk-through-a-purchase)

## The problem with buying more data

Imagine a factory using a camera to inspect metal parts. Its classifier catches common surface defects but misses hairline cracks. A vendor offers a thousand more inspection images. How many actually contain the cracks the model misses? Will training on them help without making the model worse at spotting other defects?

MIRA makes that purchase decision measurable. The buyer sets a budget, a target recall, a minimum improvement, and a tolerance for any drop in overall accuracy. MIRA compares a candidate trained with the offered samples against the baseline on held-out data. A passing result lets the buyer review the evidence and authorize payment.

### What the demo measures

The runnable experiment uses handwritten digits as a small, reproducible stand-in for defect images. In the included benchmark, the classifier was **90.48% accurate** on the diagnosis split, yet it recognized only **6 of 27 eights**. Signal Labs offered 20 labeled eights for 64 sats.

| Question | Result |
| --- | --- |
| Did the candidate meet the buyer’s target on the acceptance split? | 88.46% recall on eights against an 80% target |
| How many eights did the original model recognize on a separate final test? | 5 of 26 (19.23%) |
| How many did it recognize after training with the pack? | 24 of the same 26 (92.31%) |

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
    REQ -->|"Buyer approves and signs payment"| PAID["Native Signet settlement"]
    PAID -->|"Verify payer, amount and transaction hash"| API
    API -->|"After confirmation and digest check"| DOWNLOAD["Download training pack"]
```

Training data and evaluation stay on the application backend. Tachi records the provider’s request and the buyer’s payment. The order connects the two through signed quote terms and the dataset digest.

### How MIRA uses Tachi

| Component | Role in a purchase |
| --- | --- |
| [Signet SDK and RPC](server/signet-chain.ts) | Checks the network and queries spendable virtual transaction outputs (VTXOs). The backend uses the official Signet RPC. |
| [Local signing identities](server/keys.ts) | Keeps buyer and seller keys on the backend. Each seller signs the terms of its offer. |
| [Native checkout](server/native-payment.ts) | Uses Taurus Vault Core to build, sign, and encode the provider’s request and the buyer’s payment. The request memo binds the order ID and quote hash. |
| [Confirmation and delivery](server/checkout.ts) | Checks the settled request against the expected buyer, payment hash, and amount. The download endpoint verifies that the file matches the agreed digest. |

The repository also includes a [Solidity escrow](contracts/Mira.sol) and a [local EVM test harness](tests/procurement.test.ts) for reservation, payout, and refund experiments. The workspace purchase above settles directly in native Signet sats and requires no contract deployment.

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

1. In **Overview**, choose **New order → Analyze classifier**. Inspect the weakest class and the buyer’s policy.
2. Under **Providers**, choose **Evaluate offer**. Review target-class recall, improvement over baseline, and the overall accuracy change. If the pack misses a requirement, evaluate another offer.
3. Open **Signet wallets and funding** and choose **Check spendable balances**. Fund the buyer with the quoted price plus the 1-sat payment fee. The selected seller needs at least 2 sats to open a request and cover its 1-sat fee. Bitcoin Signet funds must be onboarded as Tachi VTXOs before checkout can spend them. [Tachi funding guide](https://docs.tachibtc.com/vtxo-quickstart/)
4. Choose **Open request**, then **Check confirmation**. Once the provider’s request is confirmed, review the amount and choose **Pay**. [Tachi payment requests](https://docs.tachibtc.com/vault/payment-requests/)
5. Choose **Check confirmation** again to unlock **Download training pack**. Open **Transactions** for the request and payment links in TachiScan.

If a broadcast response is lost, reopen the same order and check confirmation. MIRA journals the signed bytes before sending. **Resend signed transaction** submits those same bytes with the same hash.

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

A secure browser cookie identifies each visitor’s orders and dedicated Signet test wallets. The Vercel Function routes checkout operations to that visitor’s directory in a private, resumable Vercel Sandbox. Clearing site data removes access to those wallets. It runs the same Node checkout and Python evaluator as the local application. A Vercel Drive persists orders, training packs, journaled transactions, and dedicated hosted Signet identities across restarts. Fund the hosted addresses shown in **Signet wallets and funding** before authorizing a purchase.

### Maintain the deployment

1. Link the repository to the Vercel project and run `vercel env pull .env.local` to obtain its development OIDC credentials.
2. Run `pnpm install --frozen-lockfile` and `node --env-file=.env.local scripts/provision-host.mjs` from the repository root. This installs the pinned backend dependencies, checks the worker, and activates the release. Repeat after backend changes. Existing wallets and orders stay on the drive.
3. Deploy with `vercel deploy --prod`. The public workspace opens without a password.

Choose **Connect wallet** in the workspace to connect Xverse on Bitcoin Signet and see its payment address and confirmed Bitcoin balance. Tachi VTXO balances and native checkout authorization use the visitor-specific hosted wallets under **Signet wallets and funding**.
