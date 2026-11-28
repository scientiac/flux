import { Directory, File, Paths } from 'expo-file-system';

/**
 * Unsaved editor text, one file per document. Reads are synchronous so the
 * editor can render the user's in-progress text on its very first frame.
 */
const dir = new Directory(Paths.document, 'flux-cache', 'autosave');
const fileFor = (key: string) => new File(dir, encodeURIComponent(key));

export function getAutosave(key: string): string | null {
    try {
        const f = fileFor(key);
        return f.exists ? f.textSync() : null;
    } catch {
        return null;
    }
}

export function setAutosave(key: string, content: string) {
    try {
        if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
        fileFor(key).write(content);
    } catch (e) {
        console.warn('[autosave] write failed', e);
    }
}

export function clearAutosave(key: string) {
    try {
        const f = fileFor(key);
        if (f.exists) f.delete();
    } catch {
        /* ignore */
    }
}

/** Remove every autosave whose key starts with `prefix`. */
export function clearAutosaves(prefix: string) {
    try {
        if (!dir.exists) return;
        for (const item of dir.list()) {
            if (item instanceof File && decodeURIComponent(item.name).startsWith(prefix)) item.delete();
        }
    } catch {
        /* ignore */
    }
}
