/**
 * Thin provider interface unifying GitHub repos and SFTP/pubnix servers
 * for Flux's Dashboard, Editor, and Preview screens.
 */
export type SourceKind = 'github' | 'sftp';

export interface SourceEntry {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  modifiedAt?: number;
  kind: SourceKind;
}

export interface SourceDescriptor {
  id: string;
  kind: SourceKind;
  title: string;
  subtitle: string;
}

export interface SourceProvider {
  readonly kind: SourceKind;
  list(dirPath: string): Promise<SourceEntry[]>;
  read(filePath: string): Promise<string>;
  write(filePath: string, content: string): Promise<void>;
  mkdir(dirPath: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  remove(targetPath: string, isDir: boolean): Promise<void>;
}
