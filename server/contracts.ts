import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import solc from 'solc';
import { decodeFunctionResult, encodeDeployData, encodeFunctionData, type Abi, type Address, type Hex } from 'viem';
import type { Evidence, Role } from '../shared/types.ts';
import { root } from './storage.ts';

export type ContractName = 'MiraTestToken' | 'ProviderRegistry' | 'ProcurementEscrow' | 'Counter';
export type Contracts = { token: Address; registry: Address; escrow: Address };
export type Artifact = { abi: Abi; bytecode: Hex; runtimeSize: number };
export type Build = { to?: Address; data: Hex };
export type Simulation = { ok: boolean; gas: number; data: Hex; error?: string };
export interface Chain {
  addresses: Record<Role, Address>;
  simulate(role: Role, build: Build): Promise<Simulation>;
  send(role: Role, operation: string, label: string, build: Build): Promise<Evidence>;
  code(address: Address): Promise<Hex>;
  attestOffer(role: 'atlas' | 'signal', hash: Hex): string;
  verifyOffer(role: 'atlas' | 'signal', hash: Hex, signature: string): boolean;
}

const counter = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;
contract Counter {
    uint256 public count;
    function increment() external { ++count; }
}`;

type OutputContract = { abi: Abi; evm: { bytecode: { object: string }; deployedBytecode: { object: string } } };
let artifacts: Record<ContractName, Artifact> | undefined;

export function compileContracts(): Record<ContractName, Artifact> {
  if (artifacts) return artifacts;
  const input = {
    language: 'Solidity',
    sources: { 'Mira.sol': { content: readFileSync(join(root, 'contracts/Mira.sol'), 'utf8') }, 'Counter.sol': { content: counter } },
    settings: {
      evmVersion: 'cancun', optimizer: { enabled: true, runs: 1 }, viaIR: true,
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input), { import: (path: string) => {
    if (!path.startsWith('@openzeppelin/contracts/') || path.includes('..')) return { error: 'Import is outside OpenZeppelin.' };
    return { contents: readFileSync(join(root, 'node_modules', path), 'utf8') };
  } })) as { contracts: Record<string, Record<string, OutputContract>>; errors?: { severity: string; formattedMessage: string }[] };
  const errors = output.errors?.filter(error => error.severity === 'error') ?? [];
  if (errors.length || !output.contracts) throw new Error(errors.map(error => error.formattedMessage).join('\n') || 'Solidity compilation failed.');
  const names: ContractName[] = ['MiraTestToken', 'ProviderRegistry', 'ProcurementEscrow', 'Counter'];
  artifacts = Object.fromEntries(names.map(name => {
    const { abi, evm } = output.contracts[name === 'Counter' ? 'Counter.sol' : 'Mira.sol'][name];
    return [name, { abi, bytecode: `0x${evm.bytecode.object}`, runtimeSize: evm.deployedBytecode.object.length / 2 }];
  })) as Record<ContractName, Artifact>;
  return artifacts;
}

export const compilerVersion = () => solc.version();

export function deployBuild(name: ContractName, args: readonly unknown[] = []): Build {
  const { abi, bytecode } = compileContracts()[name];
  return { data: encodeDeployData({ abi, bytecode, args }) };
}

export function contractCall(to: Address, contract: ContractName, functionName: string, args: readonly unknown[] = []): Build {
  return { to, data: encodeFunctionData({ abi: compileContracts()[contract].abi, functionName, args }) };
}

export async function read<T>(chain: Chain, to: Address, contract: ContractName, functionName: string, args: readonly unknown[] = []) {
  const result = await chain.simulate('owner', contractCall(to, contract, functionName, args));
  if (!result.ok) throw new Error(`${functionName}: ${result.error ?? 'read reverted'}`);
  return decodeFunctionResult({ abi: compileContracts()[contract].abi, functionName, data: result.data }) as T;
}

export function explainRevert(data: Hex, fallback?: string) {
  // Solidity custom errors with no arguments are just their four-byte selector.
  const error = ['Unauthorized', 'InvalidTerms', 'InvalidState', 'BudgetExceeded', 'TransferFailed', 'InvalidProvider']
    .find(name => data.startsWith(encodeFunctionData({ abi: [{ type: 'function', name, inputs: [], outputs: [], stateMutability: 'pure' }], functionName: name })));
  return error ?? fallback ?? 'Contract execution reverted';
}
