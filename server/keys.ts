import { schnorr } from '@noble/curves/secp256k1.js';
import { bech32m } from '@scure/base';
import { evmAddressFromPubKey } from '@tachibtc/tachi-sdk-ts';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Address, Hex } from 'viem';
import type { Role } from '../shared/types.ts';
import { readJson, stateDir } from './storage.ts';

export const roles = ['owner', 'agent', 'atlas', 'signal', 'evaluator'] as const;
const accountFile = join(stateDir, 'signet', 'accounts.json');
type Secrets = Record<Role, string>;

export function signetReceivingAddress(publicKey: Uint8Array) {
  return bech32m.encode('tb', [1, ...bech32m.toWords(publicKey)]);
}

export function generateSecrets() {
  return Object.fromEntries(roles.map(role => [role, Buffer.from(schnorr.utils.randomSecretKey()).toString('hex')])) as Secrets;
}

export function readSignetKeys(create: boolean) {
  if (create) {
    mkdirSync(dirname(accountFile), { recursive: true, mode: 0o700 });
    try { writeFileSync(accountFile, JSON.stringify(generateSecrets(), null, 2) + '\n', { flag: 'wx', mode: 0o600 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  const secrets = readJson<Secrets>(accountFile);
  if (!secrets) throw new Error('Run pnpm signet:accounts to create the five dedicated test identities.');
  if (process.platform !== 'win32' && (statSync(accountFile).mode & 0o077) !== 0) {
    throw new Error('Set permissions to 0600 on .mira/signet/accounts.json before loading signing keys.');
  }
  return keyring(secrets);
}

export function keyring(secrets: Secrets) {
  const accounts = Object.fromEntries(roles.map(role => {
    if (!/^[0-9a-f]{64}$/i.test(secrets[role] ?? '')) throw new Error(`Invalid test signer for ${role}.`);
    const privateKey = Buffer.from(secrets[role], 'hex');
    const publicKey = schnorr.getPublicKey(privateKey);
    const pubKey = Buffer.from(publicKey).toString('hex');
    return [role, {
      pubKey, address: evmAddressFromPubKey(publicKey) as Address,
      bitcoinAddress: signetReceivingAddress(publicKey),
      sign: (message: Uint8Array) => schnorr.sign(message, privateKey),
      verify: (signature: Uint8Array, message: Uint8Array) => schnorr.verify(signature, message, publicKey),
    }];
  })) as Record<Role, { pubKey: string; address: Address; bitcoinAddress: string; sign: (message: Uint8Array) => Uint8Array; verify: (signature: Uint8Array, message: Uint8Array) => boolean }>;
  if (new Set(roles.map(role => accounts[role].address)).size !== roles.length) throw new Error('Each role needs a distinct signer.');
  const addresses = Object.fromEntries(roles.map(role => [role, accounts[role].address])) as Record<Role, Address>;
  return {
    accounts, addresses,
    attestOffer: (role: 'atlas' | 'signal', hash: Hex) => Buffer.from(accounts[role].sign(Buffer.from(hash.slice(2), 'hex'))).toString('hex'),
    verifyOffer: (role: 'atlas' | 'signal', hash: Hex, sig: string) => /^[0-9a-f]{128}$/i.test(sig) && accounts[role].verify(Buffer.from(sig, 'hex'), Buffer.from(hash.slice(2), 'hex')),
  };
}
