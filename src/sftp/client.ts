import { AppState } from 'react-native';
import {
  FluxSftpNative,
  isSftpNativeAvailable,
  type NativeGeneratedKeyPair,
  type NativeHostKeyProbe,
  type NativeWriteResult,
} from '../../modules/sftp-client/src';
import type { SourceEntry, SourceProvider } from './adapter';
import { getPinnedHostKey, pinHostKey } from './hostKeys';
import { assertSafeFileName, isWithinBaseDir, joinRemotePath, normalizeAbsolute } from './path';
import { redactSecrets } from './redact';
import { getSftpAccount, getSftpCredentials, touchSftpAccount } from './store';
import {
  HostKeyMismatchError,
  HostKeyUntrustedError,
  SftpUnavailableError,
  type SftpAccount,
  type SftpCredentials,
  type SftpEntry,
} from './types';

const MAX_EDITABLE_BYTES = 2 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 60;

type CachedBody = { content: string; fetchedAt: number };

const fileCache = new Map<string, CachedBody>();
const cacheKey = (accountId: string, path: string) => `${accountId}::${normalizeAbsolute(path)}`;

// Disconnect cleanly when the app goes to background so sockets don't dangle on mobile networks.
let lifecycleBound = false;
function bindLifecycle() {
  if (lifecycleBound) return;
  lifecycleBound = true;
  AppState.addEventListener('change', (state) => {
    if (state === 'background' || state === 'inactive') {
      disconnectAll().catch(() => {});
    }
  });
}

bindLifecycle();

function requireNative() {
  if (!FluxSftpNative) throw new SftpUnavailableError();
  return FluxSftpNative;
}

export { isSftpNativeAvailable };

export function peekCachedFile(accountId: string, remotePath: string): string | null {
  return fileCache.get(cacheKey(accountId, remotePath))?.content ?? null;
}

function rememberFile(accountId: string, remotePath: string, content: string) {
  const key = cacheKey(accountId, remotePath);
  fileCache.delete(key);
  fileCache.set(key, { content, fetchedAt: Date.now() });
  if (fileCache.size > MAX_CACHE_ENTRIES) {
    const oldest = fileCache.keys().next().value;
    if (oldest) fileCache.delete(oldest);
  }
}

export function clearFileCache(accountId?: string) {
  if (!accountId) {
    fileCache.clear();
    return;
  }
  const prefix = `${accountId}::`;
  for (const key of [...fileCache.keys()]) {
    if (key.startsWith(prefix)) fileCache.delete(key);
  }
}

function parseNativeError(
  error: unknown,
  host: string,
  port: number,
  secrets: (string | undefined)[]
): Error {
  if (error instanceof HostKeyMismatchError || error instanceof HostKeyUntrustedError || error instanceof SftpUnavailableError) {
    return error;
  }
  const code = (error as { code?: string })?.code;
  const rawMessage = error instanceof Error ? error.message : String(error ?? 'SFTP error');

  if (code === 'HOST_KEY_MISMATCH') {
    try {
      const payload = JSON.parse(rawMessage) as {
        expectedFingerprint: string;
        actualFingerprint: string;
        hostKeyType: string;
      };
      return new HostKeyMismatchError(
        host,
        port,
        payload.expectedFingerprint,
        payload.actualFingerprint,
        payload.hostKeyType
      );
    } catch {
      return new HostKeyMismatchError(host, port, 'unknown', 'unknown', 'unknown');
    }
  }

  return new Error(redactSecrets(rawMessage, secrets));
}

export async function probeHostKey(host: string, port: number): Promise<NativeHostKeyProbe> {
  const native = requireNative();
  try {
    return await native.probeHostKey(host.trim(), port);
  } catch (e) {
    throw parseNativeError(e, host, port, []);
  }
}

export async function generateEd25519KeyPair(comment = 'flux@android'): Promise<NativeGeneratedKeyPair> {
  const native = requireNative();
  try {
    return await native.generateEd25519KeyPair(comment);
  } catch (e) {
    throw parseNativeError(e, '', 22, []);
  }
}

export async function ensureConnected(
  account: SftpAccount,
  overrideCreds?: SftpCredentials
): Promise<{ resolvedBaseDir: string; homeDir: string }> {
  const native = requireNative();
  const pinned = await getPinnedHostKey(account.host, account.port);

  if (!pinned) {
    // First-time connection requires explicit TOFU approval by the user.
    const probe = await probeHostKey(account.host, account.port);
    throw new HostKeyUntrustedError({
      host: probe.host,
      port: probe.port,
      fingerprint: probe.fingerprint,
      keyType: probe.keyType,
    });
  }

  const creds = overrideCreds ?? (await getSftpCredentials(account.id));
  const secrets = [creds.privateKey, creds.passphrase, creds.password];

  try {
    const result = await native.connect({
      accountId: account.id,
      host: account.host,
      port: account.port,
      username: account.username,
      baseDir: account.baseDir || '~',
      authMethod: account.authMethod,
      privateKey: creds.privateKey ?? '',
      passphrase: creds.passphrase ?? '',
      password: creds.password ?? '',
      expectedFingerprint: pinned.fingerprint,
      expectedHostKeyType: pinned.keyType,
    });
    if (result.resolvedBaseDir && result.resolvedBaseDir !== account.resolvedBaseDir) {
      touchSftpAccount(account.id, { resolvedBaseDir: result.resolvedBaseDir }).catch(() => {});
    }
    return { resolvedBaseDir: result.resolvedBaseDir, homeDir: result.homeDir };
  } catch (e) {
    throw parseNativeError(e, account.host, account.port, secrets);
  }
}

/** Explicitly pin a verified host key fingerprint (TOFU accept or user-confirmed rotation). */
export async function trustHostKey(
  host: string,
  port: number,
  fingerprint: string,
  keyType: string
): Promise<void> {
  await pinHostKey(host, port, fingerprint, keyType);
}

/**
 * Re-checks connection once if the pooled native session was dropped by an idle
 * timeout or mobile network switch.
 */
async function withAccountSession<T>(
  accountId: string,
  op: (account: SftpAccount, resolvedBaseDir: string) => Promise<T>
): Promise<T> {
  const account = getSftpAccount(accountId);
  if (!account) throw new Error('SFTP server configuration not found.');
  const { resolvedBaseDir } = await ensureConnected(account);
  try {
    return await op(account, resolvedBaseDir);
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'NOT_CONNECTED') {
      const retryConn = await ensureConnected(account);
      return await op(account, retryConn.resolvedBaseDir);
    }
    throw parseNativeError(e, account.host, account.port, []);
  }
}

function assertInside(targetPath: string, baseDir: string) {
  if (!isWithinBaseDir(targetPath, baseDir)) {
    throw new Error('Blocked access outside the configured base directory.');
  }
}

export async function disconnect(accountId: string): Promise<void> {
  if (!FluxSftpNative) return;
  await FluxSftpNative.disconnect(accountId).catch(() => {});
}

export async function disconnectAll(): Promise<void> {
  if (!FluxSftpNative) return;
  await FluxSftpNative.disconnectAll().catch(() => {});
}

export async function listDir(accountId: string, remotePath?: string): Promise<{ path: string; entries: SftpEntry[] }> {
  const native = requireNative();
  return withAccountSession(accountId, async (_account, resolvedBaseDir) => {
    const target = remotePath ? normalizeAbsolute(remotePath) : resolvedBaseDir;
    assertInside(target, resolvedBaseDir);
    const entries = await native.listDir(accountId, target);
    const sorted = [...entries].sort((a, b) =>
      a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1
    );
    return { path: target, entries: sorted };
  });
}

export async function readFile(accountId: string, remotePath: string): Promise<string> {
  const native = requireNative();
  return withAccountSession(accountId, async (_account, resolvedBaseDir) => {
    const target = normalizeAbsolute(remotePath);
    assertInside(target, resolvedBaseDir);
    const content = await native.readFile(accountId, target, MAX_EDITABLE_BYTES);
    rememberFile(accountId, target, content);
    return content;
  });
}

export async function writeFile(
  accountId: string,
  remotePath: string,
  content: string
): Promise<NativeWriteResult> {
  const native = requireNative();
  return withAccountSession(accountId, async (_account, resolvedBaseDir) => {
    const target = normalizeAbsolute(remotePath);
    assertInside(target, resolvedBaseDir);
    const result = await native.writeFileAtomic(accountId, target, content);
    rememberFile(accountId, target, content);
    return result;
  });
}

export async function makeDir(accountId: string, parentDir: string, folderName: string): Promise<string> {
  const native = requireNative();
  const safeName = assertSafeFileName(folderName);
  return withAccountSession(accountId, async (_account, resolvedBaseDir) => {
    const target = normalizeAbsolute(joinRemotePath(parentDir, safeName));
    assertInside(target, resolvedBaseDir);
    await native.makeDir(accountId, target);
    return target;
  });
}

export async function renamePath(accountId: string, oldPath: string, newNameOrPath: string): Promise<string> {
  const native = requireNative();
  return withAccountSession(accountId, async (_account, resolvedBaseDir) => {
    const src = normalizeAbsolute(oldPath);
    const dst = newNameOrPath.includes('/')
      ? normalizeAbsolute(newNameOrPath)
      : normalizeAbsolute(joinRemotePath(src.slice(0, src.lastIndexOf('/')) || '/', assertSafeFileName(newNameOrPath)));
    assertInside(src, resolvedBaseDir);
    assertInside(dst, resolvedBaseDir);
    await native.renamePath(accountId, src, dst);
    const cached = fileCache.get(cacheKey(accountId, src));
    if (cached) {
      fileCache.delete(cacheKey(accountId, src));
      fileCache.set(cacheKey(accountId, dst), cached);
    }
    return dst;
  });
}

export async function deleteEntry(accountId: string, remotePath: string, isDir: boolean): Promise<void> {
  const native = requireNative();
  return withAccountSession(accountId, async (_account, resolvedBaseDir) => {
    const target = normalizeAbsolute(remotePath);
    assertInside(target, resolvedBaseDir);
    if (isDir) await native.deleteDir(accountId, target);
    else await native.deleteFile(accountId, target);
    fileCache.delete(cacheKey(accountId, target));
  });
}

/** SourceProvider adapter instance for a given SFTP account. */
export function createSftpProvider(accountId: string): SourceProvider {
  return {
    kind: 'sftp',
    async list(dirPath: string): Promise<SourceEntry[]> {
      const { entries } = await listDir(accountId, dirPath);
      return entries.map((e) => ({
        name: e.name,
        path: e.path,
        isDir: e.isDir,
        size: e.size,
        modifiedAt: e.modifiedAt,
        kind: 'sftp',
      }));
    },
    read: (filePath) => readFile(accountId, filePath),
    async write(filePath, content) {
      await writeFile(accountId, filePath, content);
    },
    async mkdir(dirPath) {
      const idx = dirPath.lastIndexOf('/');
      const parent = idx <= 0 ? '/' : dirPath.slice(0, idx);
      const name = dirPath.slice(idx + 1);
      await makeDir(accountId, parent, name);
    },
    async rename(oldPath, newPath) {
      await renamePath(accountId, oldPath, newPath);
    },
    remove: (targetPath, isDir) => deleteEntry(accountId, targetPath, isDir),
  };
}
