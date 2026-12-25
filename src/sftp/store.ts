import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import type { SftpAccount, SftpCredentials } from './types';

/**
 * Storage boundary:
 *  - AsyncStorage holds ONLY non-secret server metadata (host, port, user, baseDir, public key).
 *  - expo-secure-store holds ALL secrets (private keys, passphrases, passwords).
 *
 * Removing an account deletes its credentials from SecureStore too.
 */
const ACCOUNTS_KEY = 'flux_sftp_accounts_v1';

const credKey = (accountId: string, kind: keyof SftpCredentials) =>
  `flux_sftp_cred_${accountId.replace(/[^a-zA-Z0-9._-]/g, '_')}_${kind}`;

let accounts: SftpAccount[] = [];
let loaded = false;
let loadPromise: Promise<SftpAccount[]> | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((fn) => fn());

export function subscribeSftpAccounts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSftpAccountsSnapshot(): SftpAccount[] {
  return accounts;
}

export function getSftpAccount(id: string | null | undefined): SftpAccount | undefined {
  if (!id) return undefined;
  return accounts.find((a) => a.id === id);
}

export function findSftpAccountByHost(host: string): SftpAccount | undefined {
  const target = host.trim().toLowerCase();
  return accounts.find((a) => a.host.trim().toLowerCase() === target);
}

export async function loadSftpAccounts(): Promise<SftpAccount[]> {
  if (loaded) return accounts;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const raw = await AsyncStorage.getItem(ACCOUNTS_KEY);
        const parsed = raw ? (JSON.parse(raw) as SftpAccount[]) : [];
        accounts = Array.isArray(parsed) ? parsed : [];
      } catch {
        accounts = [];
      } finally {
        loaded = true;
        notify();
      }
      return accounts;
    })();
  }
  return loadPromise;
}

async function persistAccounts(next: SftpAccount[]) {
  accounts = next;
  notify();
  await AsyncStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
}

export function useSftpAccounts(): SftpAccount[] {
  return useSyncExternalStore(subscribeSftpAccounts, getSftpAccountsSnapshot);
}

export async function upsertSftpAccount(account: SftpAccount): Promise<SftpAccount> {
  await loadSftpAccounts();
  const idx = accounts.findIndex((a) => a.id === account.id);
  const next = idx >= 0 ? [...accounts.slice(0, idx), account, ...accounts.slice(idx + 1)] : [account, ...accounts];
  await persistAccounts(next);
  return account;
}

export async function touchSftpAccount(accountId: string, patch?: Partial<Pick<SftpAccount, 'resolvedBaseDir' | 'lastOpenedAt' | 'monospaceDefault'>>): Promise<void> {
  await loadSftpAccounts();
  const existing = accounts.find((a) => a.id === accountId);
  if (!existing) return;
  await upsertSftpAccount({
    ...existing,
    lastOpenedAt: patch?.lastOpenedAt ?? Date.now(),
    ...(patch?.resolvedBaseDir ? { resolvedBaseDir: patch.resolvedBaseDir } : {}),
    ...(patch?.monospaceDefault !== undefined ? { monospaceDefault: patch.monospaceDefault } : {}),
  });
}

export async function saveSftpCredentials(accountId: string, creds: SftpCredentials): Promise<void> {
  const ops: Promise<void>[] = [];
  if (creds.privateKey !== undefined) {
    ops.push(
      creds.privateKey
        ? SecureStore.setItemAsync(credKey(accountId, 'privateKey'), creds.privateKey)
        : SecureStore.deleteItemAsync(credKey(accountId, 'privateKey'))
    );
  }
  if (creds.passphrase !== undefined) {
    ops.push(
      creds.passphrase
        ? SecureStore.setItemAsync(credKey(accountId, 'passphrase'), creds.passphrase)
        : SecureStore.deleteItemAsync(credKey(accountId, 'passphrase'))
    );
  }
  if (creds.password !== undefined) {
    ops.push(
      creds.password
        ? SecureStore.setItemAsync(credKey(accountId, 'password'), creds.password)
        : SecureStore.deleteItemAsync(credKey(accountId, 'password'))
    );
  }
  await Promise.all(ops);
}

export async function getSftpCredentials(accountId: string): Promise<SftpCredentials> {
  const [privateKey, passphrase, password] = await Promise.all([
    SecureStore.getItemAsync(credKey(accountId, 'privateKey')),
    SecureStore.getItemAsync(credKey(accountId, 'passphrase')),
    SecureStore.getItemAsync(credKey(accountId, 'password')),
  ]);
  return {
    privateKey: privateKey ?? undefined,
    passphrase: passphrase ?? undefined,
    password: password ?? undefined,
  };
}

export async function deleteSftpCredentials(accountId: string): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(credKey(accountId, 'privateKey')).catch(() => {}),
    SecureStore.deleteItemAsync(credKey(accountId, 'passphrase')).catch(() => {}),
    SecureStore.deleteItemAsync(credKey(accountId, 'password')).catch(() => {}),
  ]);
}

export async function removeSftpAccount(accountId: string): Promise<void> {
  await loadSftpAccounts();
  await deleteSftpCredentials(accountId);
  const next = accounts.filter((a) => a.id !== accountId);
  await persistAccounts(next);
}

export function createSftpAccountId(): string {
  return `sftp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
