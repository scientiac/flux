/**
 * Normalize and validate remote POSIX paths so accidental ".." traversal
 * cannot escape the configured base directory.
 */

export function normalizeBaseDir(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\\/g, '/');
  if (!trimmed || trimmed === '~') return '~';
  if (trimmed.startsWith('~/')) {
    const rest = normalizeRelative(trimmed.slice(2));
    return rest ? `~/${rest}` : '~';
  }
  if (trimmed.startsWith('/')) {
    return normalizeAbsolute(trimmed);
  }
  // Treat bare relative paths like "public_gemini" as relative to $HOME.
  const rest = normalizeRelative(trimmed);
  return rest ? `~/${rest}` : '~';
}

export function normalizeAbsolute(path: string): string {
  const clean = path.replace(/\\/g, '/');
  const stack: string[] = [];
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.length ? '/' + stack.join('/') : '/';
}

export function normalizeRelative(path: string): string {
  const clean = path.replace(/\\/g, '/');
  const stack: string[] = [];
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!stack.length) {
        throw new Error('Invalid path: cannot traverse above the base directory.');
      }
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.join('/');
}

export function joinRemotePath(dir: string, name: string): string {
  const cleanName = (name || '').trim().replace(/\\/g, '/');
  if (!cleanName || cleanName.includes('\u0000')) {
    throw new Error('Invalid filename or path.');
  }
  const cleanDir = dir.replace(/\/+$/, '');
  if (cleanDir === '' || cleanDir === '/') {
    return '/' + cleanName.replace(/^\/+/, '');
  }
  return `${cleanDir}/${cleanName.replace(/^\/+/, '')}`;
}

export function assertSafeFileName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Name cannot be empty.');
  if (trimmed === '.' || trimmed === '..' || /[\\/\u0000]/.test(trimmed)) {
    throw new Error('Name cannot contain slashes or special path segments.');
  }
  return trimmed;
}

export function parentRemotePath(path: string): string {
  const norm = normalizeAbsolute(path);
  const idx = norm.lastIndexOf('/');
  return idx <= 0 ? '/' : norm.slice(0, idx);
}

export function isWithinBaseDir(targetPath: string, baseDir: string): boolean {
  const normBase = normalizeAbsolute(baseDir);
  const normTarget = normalizeAbsolute(targetPath);
  if (normBase === '/') return true;
  return normTarget === normBase || normTarget.startsWith(normBase + '/');
}

export function displayRelativePath(fullPath: string, baseDir: string): string {
  const normBase = normalizeAbsolute(baseDir);
  const normFull = normalizeAbsolute(fullPath);
  if (normFull === normBase) return '';
  if (normFull.startsWith(normBase + '/')) {
    return normFull.slice(normBase.length + 1);
  }
  return normFull;
}
