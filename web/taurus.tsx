import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import type { TaurusPaymentTerms } from '../shared/types.ts';
import { Code } from './report.tsx';

export type TaurusAccount = { publicKey: string; address: string };
const accountEvents = ['accountsChanged', 'networkChanged', 'lock', 'disconnect'] as const;
type AccountEvent = (typeof accountEvents)[number];
type TaurusProvider = {
  isTachi: boolean;
  connect(options: { network: 'signet' }): Promise<{ accepted: boolean; origin: string }>;
  getAccountInfo(): Promise<{ network: string; xOnlyHex: string; address: string }>;
  disconnect(): Promise<unknown>;
  signPaymentRequest(terms: TaurusPaymentTerms): Promise<{ signedTachiTxHex: string; from: string }>;
  on(event: AccountEvent, listener: () => void): void;
  removeListener(event: AccountEvent, listener: () => void): void;
};

function taurusProvider() {
  const provider = (window as Window & { tachi?: TaurusProvider }).tachi;
  return provider?.isTachi && typeof provider.signPaymentRequest === 'function' ? provider : undefined;
}

async function accountInfo(provider: TaurusProvider): Promise<TaurusAccount> {
  const account = await provider.getAccountInfo();
  if (account?.network !== 'signet') throw new Error('Switch TAURUS to Signet and connect again.');
  if (!/^[a-f\d]{64}$/i.test(account.xOnlyHex) || typeof account.address !== 'string' || !account.address.startsWith('tb1')) {
    throw new Error('TAURUS did not provide a valid Signet account.');
  }
  return { publicKey: account.xOnlyHex.toLowerCase(), address: account.address };
}

export async function signTaurusPayment(publicKey: string, terms: TaurusPaymentTerms) {
  const provider = taurusProvider();
  if (!provider || (await accountInfo(provider)).publicKey !== publicKey) {
    throw new Error('Connect the TAURUS account attached to this order.');
  }
  const signed = await provider.signPaymentRequest(terms);
  if (signed?.from?.toLowerCase() !== publicKey || typeof signed.signedTachiTxHex !== 'string') {
    throw new Error('TAURUS did not return a payment signed by this order’s buyer.');
  }
  return signed.signedTachiTxHex;
}

export function TaurusWallet({ account, onAccount }: { account?: TaurusAccount; onAccount: (account?: TaurusAccount) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const provider = taurusProvider();
    if (!provider || !account) return;
    function changed() {
      onAccount(undefined);
      setMessage('TAURUS changed or locked. Connect again to refresh the buyer.');
    }
    for (const event of accountEvents) provider.on(event, changed);
    return () => { for (const event of accountEvents) provider.removeListener(event, changed); };
  }, [account, onAccount]);

  async function toggleConnection() {
    setBusy(true);
    setMessage('');
    setMissing(false);
    try {
      const provider = taurusProvider();
      if (!provider) {
        setMissing(true);
        throw new Error('Install or update TAURUS Vault, then reload the workspace.');
      }
      if (account) {
        await provider.disconnect();
        onAccount(undefined);
        setMessage('');
      } else {
        const approval = await provider.connect({ network: 'signet' });
        if (!approval?.accepted || approval.origin !== window.location.origin) throw new Error('Approve MIRA’s connection in TAURUS.');
        onAccount(await accountInfo(provider));
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to connect to TAURUS.');
    } finally { setBusy(false); }
  }

  return <section className="panel checkout-panel wallet-connection" aria-label="TAURUS Signet wallet">
    <div><h2>{account ? 'TAURUS connected' : 'TAURUS Signet wallet'}</h2>
      <p>{account ? 'New orders use this TAURUS account as the buyer.' : 'Connect TAURUS to buy training packs with native Tachi Signet sats.'}</p>
      {account && <><p>Wallet address <Code value={account.address} /></p><p>Tachi key <Code value={account.publicKey} /></p></>}
      {message && <p role="status">{message} {missing && <a className="text-link" href="https://chromewebstore.google.com/detail/taurus-vault/jelaccmjgipfegedpbdlgmmhikjhmnlo" target="_blank" rel="noreferrer">Get TAURUS ↗</a>}</p>}
    </div>
    <button type="button" className="button button-outline compact" disabled={busy} onClick={() => void toggleConnection()}><Wallet size={17} />
      {busy ? 'Check TAURUS…' : account ? 'Disconnect TAURUS' : 'Connect TAURUS'}
    </button>
  </section>;
}
