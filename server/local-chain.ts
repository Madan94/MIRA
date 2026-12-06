import { createBlock } from '@ethereumjs/block';
import { Common, Hardfork, Mainnet } from '@ethereumjs/common';
import { createAccount, createAddressFromString } from '@ethereumjs/util';
import { createVM } from '@ethereumjs/vm';
import { bytesToHex, hexToBytes, type Address } from 'viem';
import type { Role } from '../shared/types.ts';
import { explainRevert, type Build, type Chain } from './contracts.ts';
import { generateSecrets, keyring, roles } from './keys.ts';

export async function localChain(now = () => Math.floor(Date.now() / 1000)): Promise<Chain> {
  const keys = keyring(generateSecrets());
  const common = new Common({ chain: Mainnet, hardfork: Hardfork.Cancun });
  const vm = await createVM({ common });
  for (const role of roles) await vm.stateManager.putAccount(createAddressFromString(keys.addresses[role]), createAccount({ balance: 10n ** 20n }));

  async function execute(role: Role, build: Build) {
    const caller = createAddressFromString(keys.addresses[role]);
    const data = hexToBytes(build.data);
    const intrinsic = 21_000 + data.reduce((sum, byte) => sum + (byte === 0 ? 4 : 16), 0)
      + (build.to ? 0 : 32_000 + 2 * Math.ceil(data.length / 32));
    const block = createBlock({ header: { timestamp: BigInt(now()) } }, { common });
    const response = await vm.evm.runCall({
      caller, origin: caller, data, gasLimit: BigInt(1_000_000 - intrinsic),
      to: build.to ? createAddressFromString(build.to) : undefined, block,
    });
    const { returnValue, executionGasUsed, exceptionError } = response.execResult;
    return {
      ok: !exceptionError, data: bytesToHex(returnValue), gas: Number(executionGasUsed) + intrinsic,
      error: exceptionError?.error, address: response.createdAddress?.toString() as Address | undefined,
    };
  }

  return {
    ...keys,
    async simulate(role, build) {
      await vm.stateManager.checkpoint();
      try { return await execute(role, build); }
      finally { await vm.stateManager.revert(); }
    },
    async send(role, _operation, label, build) {
      const result = await execute(role, build);
      if (!result.ok) throw new Error(`${label}: ${explainRevert(result.data, result.error)}`);
      return { label, role, status: 'local-success', gas: result.gas, ...(result.address ? { contract: result.address } : {}) };
    },
    async code(address) { return bytesToHex(await vm.stateManager.getCode(createAddressFromString(address))); },
  };
}
