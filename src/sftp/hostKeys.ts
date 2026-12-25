import * as SecureStore from 'expo-secure-store';
import type { HostFingerprint } from './types';

/**
 * Host key fingerprints are pinned in expo-secure-store (never blindly trusted)
 * so tampering with AsyncStorage alone cannot silently bypass TOFU verification.
 */
const keyForHost = (host: string, port: number) => {
  const safeHost = host.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  return `flux_sftp_hostkey_${safeHost}_${port}`;
};

export async function getPinnedHostKey(host: string, port: number): Promise<HostFingerprint | null> {
  try {
    const raw = await SecureStore.getItemAsync(keyForHost(host, port));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HostFingerprint>;
    if (!parsed.fingerprint || !parsed.keyType) return null;
    return {
      host: host.trim().toLowerCase(),
      port,
      fingerprint: parsed.fingerprint,
      keyType: parsed.keyType,
      pinnedAt: parsed.pinnedAt ?? Date.now(),
    };
  } catch {
    return null;
  }
}

export async function pinHostKey(host: string, port: number, fingerprint: string, keyType: string): Promise<HostFingerprint> {
  const record: HostFingerprint = {
    host: host.trim().toLowerCase(),
    port,
    fingerprint: fingerprint.trim(),
    keyType: keyType.trim() || 'unknown',
    pinnedAt: Date.now(),
  };
  await SecureStore.setItemAsync(keyForHost(host, port), JSON.stringify(record));
  return record;
}

export async function removePinnedHostKey(host: string, port: number): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(keyForHost(host, port));
  } catch {
    /* ignore missing entry */
  }
}
