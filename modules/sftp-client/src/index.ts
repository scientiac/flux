import { requireOptionalNativeModule } from 'expo';

export interface NativeHostKeyProbe {
  host: string;
  port: number;
  fingerprint: string;
  keyType: string;
  keyBase64: string;
}

export interface NativeGeneratedKeyPair {
  privateKeyOpenSsh: string;
  publicKeyOpenSsh: string;
  fingerprint: string;
  keyType: 'ssh-ed25519';
}

export interface NativeSftpEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  modifiedAt: number;
}

export interface NativeConnectParams {
  accountId: string;
  host: string;
  port: number;
  username: string;
  baseDir: string;
  authMethod: 'key' | 'password';
  privateKey?: string;
  passphrase?: string;
  password?: string;
  expectedFingerprint: string;
  expectedHostKeyType?: string;
}

export interface NativeConnectResult {
  connected: boolean;
  resolvedBaseDir: string;
  homeDir: string;
  fingerprint: string;
  keyType: string;
}

export interface NativeWriteResult {
  path: string;
  atomic: boolean;
  bytesWritten: number;
  modifiedAt?: number;
}

export interface NativeFileStat {
  exists: boolean;
  path: string;
  isDir: boolean;
  size: number;
  modifiedAt: number;
}

export interface NativeReadResult {
  path: string;
  content: string;
  size: number;
  modifiedAt: number;
}

export interface NativeExecResult {
  command: string;
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

export interface FluxSftpNativeModule {
  probeHostKey(host: string, port: number): Promise<NativeHostKeyProbe>;
  generateEd25519KeyPair(comment: string): Promise<NativeGeneratedKeyPair>;
  connect(params: NativeConnectParams): Promise<NativeConnectResult>;
  disconnect(accountId: string): Promise<void>;
  disconnectAll(): Promise<void>;
  listDir(accountId: string, remotePath: string): Promise<NativeSftpEntry[]>;
  statFile(accountId: string, remotePath: string): Promise<NativeFileStat>;
  readFile(accountId: string, remotePath: string, maxBytes: number): Promise<string>;
  readFileWithMeta(accountId: string, remotePath: string, maxBytes: number): Promise<NativeReadResult>;
  writeFileAtomic(accountId: string, remotePath: string, content: string): Promise<NativeWriteResult>;
  execCommand(accountId: string, cwd: string, command: string, timeoutMs: number): Promise<NativeExecResult>;
  makeDir(accountId: string, remotePath: string): Promise<void>;
  renamePath(accountId: string, oldPath: string, newPath: string): Promise<void>;
  deleteFile(accountId: string, remotePath: string): Promise<void>;
  deleteDir(accountId: string, remotePath: string): Promise<void>;
}

/**
 * Returns null in Expo Go, web, or builds without the local Android module compiled in,
 * so importing this package never crashes at startup.
 */
export const FluxSftpNative: FluxSftpNativeModule | null =
  requireOptionalNativeModule<FluxSftpNativeModule>('FluxSftp');

export const isSftpNativeAvailable = (): boolean => FluxSftpNative !== null;
