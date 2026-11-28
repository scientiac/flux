import { Directory, File, Paths } from 'expo-file-system';

/**
 * Images that live in a GitHub repo (blob / contents API URLs needing auth) are
 * downloaded by us into an on-device cache and shown from the local file.
 * That's more reliable than asking the image view to fetch with auth headers,
 * and a blob URL is content-addressed, so a cached file is valid forever.
 */

const dir = new Directory(Paths.cache, 'flux-images');
const known = new Map<string, string>(); // url -> file uri
const inflight = new Map<string, Promise<string>>();

/** Formats the image view can decode (GIF/WebP animate). */
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'heic', 'heif', 'jfif', 'pjpeg', 'apng']);

const extOf = (path: string) => {
    const clean = path.split(/[?#]/)[0];
    const name = clean.split('/').pop() ?? '';
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

/**
 * Can this path be shown as an image? 'yes' for image extensions, 'no' for other
 * known file types (video, pdf, ...), 'maybe' when there's no extension to go by.
 */
export function previewable(path: string): 'yes' | 'no' | 'maybe' {
    const ext = extOf(path);
    if (!ext) return 'maybe';
    if (IMAGE_EXT.has(ext)) return 'yes';
    return /^[a-z0-9]{1,5}$/.test(ext) && !path.includes('?') ? 'no' : 'maybe';
}

export const needsAuthDownload = (uri: string) => uri.startsWith('https://api.github.com/');

function hash(s: string) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
}

function fileFor(url: string, name?: string) {
    const sha = url.match(/\/git\/blobs\/([0-9a-f]{40})/)?.[1];
    const ext = name ? extOf(name) : extOf(url);
    return new File(dir, `${sha ?? hash(url)}${ext ? '.' + ext : ''}`);
}

/** Local file for `url` if it's already downloaded (synchronous). */
export function cachedImage(url: string, name?: string): string | null {
    const hit = known.get(url);
    if (hit) return hit;
    try {
        const f = fileFor(url, name);
        if (f.exists && (f.size ?? 0) > 0) {
            known.set(url, f.uri);
            return f.uri;
        }
    } catch {
        /* ignore */
    }
    return null;
}

/** Forget a cached file (e.g. it turned out to be undecodable) so the next attempt re-downloads. */
export function evictImage(url: string, name?: string) {
    known.delete(url);
    try {
        const f = fileFor(url, name);
        if (f.exists) f.delete();
    } catch {
        /* ignore */
    }
}

// A few downloads at a time keeps a full grid from saturating the connection.
const MAX_PARALLEL = 4;
let running = 0;
const waiting: (() => void)[] = [];
const acquire = () => (running < MAX_PARALLEL ? (running++, Promise.resolve()) : new Promise<void>(r => waiting.push(() => { running++; r(); })));
const release = () => { running--; waiting.shift()?.(); };

export function downloadImage(url: string, headers: Record<string, string> | undefined, name?: string): Promise<string> {
    const cached = cachedImage(url, name);
    if (cached) return Promise.resolve(cached);
    let p = inflight.get(url);
    if (!p) {
        p = (async () => {
            await acquire();
            try {
                const res = await fetch(url, { headers });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const bytes = new Uint8Array(await res.arrayBuffer());
                if (!bytes.length) throw new Error('empty image');
                if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
                const f = fileFor(url, name);
                f.write(bytes);
                known.set(url, f.uri);
                return f.uri;
            } finally {
                release();
            }
        })().finally(() => inflight.delete(url));
        inflight.set(url, p);
    }
    return p;
}
