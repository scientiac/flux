export type SftpAuthMethod = 'key' | 'password';

export interface SftpAccount {
  id: string;
  label: string;
  host: string;
  port: number;
  username: string;
  baseDir: string;
  authMethod: SftpAuthMethod;
  /** Optional public key displayed in setup so the user can copy it into ~/.ssh/authorized_keys. */
  publicKey?: string;
  /** Non-secret fingerprint of the keypair (e.g. SHA256:...). */
  publicKeyFingerprint?: string;
  /** Optional public URL (e.g. gemini://, gopher://, spartan://, or https://). */
  capsuleUrl?: string;
  /** Preferred editor font for .gmi files on this server. */
  monospaceDefault?: boolean;
  /** Last resolved absolute path for baseDir after expanding "~". */
  resolvedBaseDir?: string;
  createdAt: number;
  lastOpenedAt?: number;
}

export interface SftpEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  modifiedAt: number;
}

export interface HostFingerprint {
  host: string;
  port: number;
  fingerprint: string;
  keyType: string;
  pinnedAt: number;
}

export interface SftpCredentials {
  privateKey?: string;
  passphrase?: string;
  password?: string;
}

export class SftpUnavailableError extends Error {
  readonly code = 'SFTP_NATIVE_UNAVAILABLE';
  constructor() {
    super(
      'SFTP requires the native Android module, which is not available in Expo Go. Build Flux with a dev client or the release APK.'
    );
    this.name = 'SftpUnavailableError';
  }
}

export class HostKeyMismatchError extends Error {
  readonly code = 'HOST_KEY_MISMATCH';
  constructor(
    readonly host: string,
    readonly port: number,
    readonly expectedFingerprint: string,
    readonly actualFingerprint: string,
    readonly hostKeyType: string
  ) {
    super(`Host key changed for ${host}:${port}. Connection blocked for your security.`);
    this.name = 'HostKeyMismatchError';
  }
}

export class HostKeyUntrustedError extends Error {
  readonly code = 'HOST_KEY_UNTRUSTED';
  constructor(readonly probe: Omit<HostFingerprint, 'pinnedAt'>) {
    super(`Verify the SHA-256 host key fingerprint for ${probe.host}:${probe.port} before connecting.`);
    this.name = 'HostKeyUntrustedError';
  }
}
