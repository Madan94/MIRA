import { useEffect, useRef, useState } from 'react';
import { Wallet } from 'lucide-react';
import { Code } from './report.tsx';

const provider = 'XverseProviders.BitcoinProvider';
const remembered = 'mira.xverse.connected';

export function ConnectWallet() {
  const [account, setAccount] = useState<{ address: string; balance?: string }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [missing, setMissing] = useState(false);
  const sequence = useRef(0);

  function clearConnection() {
    ++sequence.current;
    sessionStorage.removeItem(remembered);
    setAccount(undefined);
    setBusy(false);
  }

  async function connect(restore = false) {
    const current = ++sequence.current;
    setBusy(true);
    setMessage('');
    setMissing(false);
    try {
      const { request, isProviderInstalled, AddressPurpose } = await import('@sats-connect/core');
      if (!isProviderInstalled(provider)) {
        setMissing(true);
        throw new Error('Install the Xverse browser extension, then return here and connect.');
      }
      const result = restore ? await request('wallet_getAccount', null, provider)
        : await request('wallet_connect', { addresses: [AddressPurpose.Payment], network: 'Signet', message: 'Share your Bitcoin Signet payment address with MIRA.' }, provider);
      if (current !== sequence.current) return;
      if (result.status === 'error') throw new Error(result.error.message || 'Wallet connection was declined.');
      if (result.result.network?.bitcoin?.name !== 'Signet') throw new Error('Switch Xverse to Bitcoin Signet, then connect again.');
      const address = result.result.addresses.find(item => item.purpose === AddressPurpose.Payment)?.address;
      if (!address) throw new Error('Xverse did not return a Signet payment address.');
      sessionStorage.setItem(remembered, 'yes');
      setAccount({ address });
      const balance = await request('getBalance', null, provider).catch(() => undefined);
      if (current === sequence.current && balance?.status === 'success') setAccount({ address, balance: balance.result.confirmed });
    } catch (error) {
      if (current !== sequence.current) return;
      clearConnection();
      setMessage(error instanceof Error ? error.message : 'Unable to connect to Xverse.');
    } finally { if (current === sequence.current) setBusy(false); }
  }

  useEffect(() => {
    if (sessionStorage.getItem(remembered)) void connect(true);
    return () => { ++sequence.current; };
  }, []);
  useEffect(() => {
    if (!account) return;
    let alive = true;
    let remove: (() => void)[] = [];
    void import('@sats-connect/core').then(({ addListener }) => {
      if (!alive) return;
      remove = ['accountChange', 'networkChange', 'disconnect'].map(eventName =>
        addListener({ eventName, cb: () => { clearConnection(); setMessage('Wallet changed or disconnected. Connect again to refresh the account.'); } }, provider));
    });
    return () => { alive = false; remove.forEach(unsubscribe => unsubscribe()); };
  }, [account?.address]);

  async function disconnect() {
    setBusy(true);
    try {
      const { request } = await import('@sats-connect/core');
      const result = await request('wallet_disconnect', null, provider);
      if (result.status === 'error') throw new Error(result.error.message);
      clearConnection(); setMessage('');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to disconnect Xverse.'); }
    finally { setBusy(false); }
  }

  return <section className="panel checkout-panel wallet-connection" aria-label="Connect wallet">
    <div><h2>{account ? 'Xverse connected' : 'Bitcoin wallet'}</h2>
      <p>{account ? 'Bitcoin Signet' : 'Connect Xverse to view your Bitcoin Signet address and balance. You can evaluate offers without a wallet.'}</p>
      {account && <p><Code value={account.address} /> {account.balance !== undefined && <span> · {account.balance} confirmed sats</span>}</p>}
      <p>Training-pack payments use the dedicated Tachi wallets under Signet wallets and funding.</p>
      {message && <p role="status">{message} {missing && <a className="text-link" href="https://www.xverse.app/download" target="_blank" rel="noreferrer">Get Xverse ↗</a>}</p>}
    </div>
    <button type="button" className="button button-outline compact" disabled={busy} onClick={() => void (account ? disconnect() : connect())}><Wallet size={17} />{busy ? 'Waiting for Xverse…' : account ? 'Disconnect wallet' : 'Connect wallet'}</button>
  </section>;
}
