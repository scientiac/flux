/**
 * Smol Pub (https://smol.pub) support: a gemtext journal on the Web, Gemini and Gopher.
 *
 * Publishing mirrors the official `smolpub.sh` CLI exactly:
 *   POST https://smol.pub/posts/save           multipart: title, slug, content   (302 = created)
 *   POST https://smol.pub/posts/<slug>/update  same fields                       (fallback / edits)
 *   Cookie: smolpub=<token>
 * and the CLI's file format: "# Title", a blank line, then the gemtext body.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

export const SMOLPUB_HOST = 'https://smol.pub';
const TOKEN_KEY = 'smolpub_token';
const POSTS_KEY = 'flux_smolpub_posts';
const PROFILE_KEY = 'flux_smolpub_profile';

// ---------------------------------------------------------------- types

export type SmolPost = {
    id: string;
    title: string;
    slug: string;
    body: string;
    createdAt: string;
    updatedAt: string;
    /** Set once smol.pub accepted the post. */
    publishedAt?: string;
    /** Slug it was published under (changing the slug publishes a new post). */
    publishedSlug?: string;
    /** Fingerprint of title+slug+body at the last successful publish. */
    publishedHash?: string;
    /** What was last published, so unpublished edits can be discarded. */
    publishedCopy?: { title: string; slug: string; body: string };
};

/** `domain`: custom domain attached in smol.pub → Settings → Domain (serves Web + Gemini; Gopher stays on smol.pub). */
export type SmolProfile = { username?: string; domain?: string; description?: string };

export type SmolStatus = 'unpublished' | 'published' | 'edited';

type State = { loaded: boolean; posts: SmolPost[]; profile: SmolProfile; hasToken: boolean };

// ---------------------------------------------------------------- store

let state: State = { loaded: false, posts: [], profile: {}, hasToken: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; emit(); };

let loading: Promise<void> | null = null;
export function loadSmolPub() {
    if (!loading) {
        loading = (async () => {
            try {
                const [posts, profile, token] = await Promise.all([
                    AsyncStorage.getItem(POSTS_KEY),
                    AsyncStorage.getItem(PROFILE_KEY),
                    SecureStore.getItemAsync(TOKEN_KEY),
                ]);
                set({
                    loaded: true,
                    posts: posts ? JSON.parse(posts) : [],
                    profile: profile ? JSON.parse(profile) : {},
                    hasToken: !!token,
                });
            } catch (e) {
                console.warn('[smolpub] load failed', e);
                set({ loaded: true });
            }
        })();
    }
    return loading;
}

export function useSmolPub(): State {
    const snap = useSyncExternalStore(
        l => { listeners.add(l); return () => { listeners.delete(l); }; },
        () => state,
    );
    if (!snap.loaded) loadSmolPub();
    return snap;
}

const persistPosts = (posts: SmolPost[]) => {
    set({ posts });
    AsyncStorage.setItem(POSTS_KEY, JSON.stringify(posts)).catch(e => console.warn('[smolpub] save failed', e));
};

export function getSmolPost(id: string) {
    return state.posts.find(p => p.id === id);
}

export function upsertSmolPost(post: SmolPost) {
    const i = state.posts.findIndex(p => p.id === post.id);
    const posts = i === -1 ? [post, ...state.posts] : state.posts.map(p => (p.id === post.id ? post : p));
    persistPosts(posts);
}

export function removeSmolPost(id: string) {
    persistPosts(state.posts.filter(p => p.id !== id));
}

export async function setSmolProfile(profile: SmolProfile) {
    const clean: SmolProfile = {
        username: profile.username?.trim().toLowerCase().replace(/\.smol\.pub$/, '') || undefined,
        domain: cleanDomain(profile.domain) || undefined,
        description: profile.description?.trim() || undefined,
    };
    set({ profile: clean });
    await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(clean));
}

export async function setSmolToken(token: string | null) {
    const t = token?.trim();
    if (t) await SecureStore.setItemAsync(TOKEN_KEY, t);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
    set({ hasToken: !!t });
}

export const getSmolToken = () => SecureStore.getItemAsync(TOKEN_KEY);

/**
 * Forget the Smol Pub account in this app: token (secure storage), username and domain.
 * Posts saved on the device are kept unless `deletePosts`. Nothing is touched on smol.pub.
 */
export async function disconnectSmolPub({ deletePosts }: { deletePosts: boolean }) {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await AsyncStorage.removeItem(PROFILE_KEY);
    if (deletePosts) await AsyncStorage.removeItem(POSTS_KEY);
    set({ hasToken: false, profile: {}, ...(deletePosts ? { posts: [] } : {}) });
}

export const newSmolId = () => `smol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// ---------------------------------------------------------------- post helpers

/** Cheap content fingerprint to tell "published" from "edited since publishing". */
export function fingerprint(p: Pick<SmolPost, 'title' | 'slug' | 'body'>) {
    const s = `${p.title}\u0000${p.slug}\u0000${p.body}`;
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + ':' + s.length;
}

export function statusOf(p: SmolPost): SmolStatus {
    if (!p.publishedAt) return 'unpublished';
    return p.publishedHash === fingerprint(p) ? 'published' : 'edited';
}

/** URL-safe slug, like a CLI filename without extension. Empty in -> empty out. */
export function slugify(input: string) {
    return input
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^[-.]+|[-.]+$/g, '')
        .slice(0, 80);
}

/** smol.pub's default slug is the timestamp the post was written on. */
export const timestampSlug = (d = new Date()) => String(Math.floor(d.getTime() / 1000));

/** "https://Example.com/blog/" -> "example.com" (host only). */
export function cleanDomain(input?: string) {
    return (input ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].replace(/\.$/, '');
}

/** The journal's host: the custom domain if one is attached, else <username>.smol.pub. */
export function journalHost(username?: string, domain?: string) {
    return domain || (username ? `${username}.smol.pub` : undefined);
}

export function journalUrl(username?: string, domain?: string) {
    const host = journalHost(username, domain);
    return host ? `https://${host}` : undefined;
}

export function postUrl(username: string | undefined, slug: string, domain?: string) {
    const base = journalUrl(username, domain);
    return base ? `${base}/${encodeURIComponent(slug)}` : undefined;
}

/** All of a journal's addresses (the manual: Web + Gemini follow the domain, Gopher can't). */
export function journalAddresses(username?: string, domain?: string) {
    if (!username && !domain) return [];
    const host = journalHost(username, domain)!;
    return [
        { kind: 'web' as const, url: `https://${host}` },
        { kind: 'gemini' as const, url: `gemini://${host}` },
        ...(username ? [{ kind: 'gopher' as const, url: `gopher://smol.pub/1/${username}` }] : []),
        { kind: 'feed' as const, url: `https://${host}/atom.xml` },
    ];
}

// ---------------------------------------------------------------- CLI file format

/** Problems that make a post unpublishable (the CLI only warned; the app blocks). */
export function validate(p: Pick<SmolPost, 'title' | 'slug'>): string | null {
    if (!p.title.trim()) return 'Add a title: it becomes the first line ("# Title").';
    if (/[\r\n]/.test(p.title)) return 'The title must be a single line.';
    if (!p.slug.trim()) return 'Add a slug: it becomes the post’s URL.';
    if (slugify(p.slug) !== p.slug) return 'The slug can only use a–z, 0–9, "-", "_" and ".".';
    return null;
}

/** Exactly what smolpub.sh sends: title = line 1 minus "# ", content = line 3 onwards, trailing newlines trimmed. */
export function payloadOf(p: Pick<SmolPost, 'title' | 'body'>) {
    return { title: p.title.trim(), content: p.body.replace(/\s+$/, '') };
}

/** A file you can publish with smolpub.sh (save it under the slug as its filename). */
export function toCliFile(p: Pick<SmolPost, 'title' | 'body'>) {
    const { title, content } = payloadOf(p);
    return `# ${title}\n\n${content}\n`;
}

/** Parse a smolpub.sh file ("# Title", blank line, body). Returns null if it isn't one. */
export function fromCliFile(text: string): { title: string; body: string } | null {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (!lines[0]?.startsWith('# ') || (lines.length > 1 && lines[1] !== '')) return null;
    return { title: lines[0].slice(2).trim(), body: lines.slice(2).join('\n').replace(/\s+$/, '') };
}

// ---------------------------------------------------------------- publishing

export class SmolPubError extends Error {
    constructor(message: string, readonly kind: 'auth' | 'network' | 'rejected' | 'invalid') {
        super(message);
    }
}

type Attempt = { ok: boolean; status: number; finalUrl: string; loginRedirect: boolean };

async function postForm(path: string, fields: { title: string; slug: string; content: string }, token: string): Promise<Attempt> {
    const url = `${SMOLPUB_HOST}${path}`;
    const form = new FormData();
    // Same three fields as `curl --form-string`, in the same order.
    form.append('title', fields.title);
    form.append('slug', fields.slug);
    form.append('content', fields.content);

    let res: Response;
    try {
        res = await fetch(url, {
            method: 'POST',
            body: form,
            // Only our cookie: 'omit' keeps Android's shared cookie jar out of the request,
            // which would otherwise replace this header.
            credentials: 'omit',
            headers: { Cookie: `smolpub=${token}` },
        });
    } catch (e: any) {
        throw new SmolPubError(e?.message || 'Network request failed', 'network');
    }

    // The CLI treats a 302 as success. Android follows redirects itself, so a redirect
    // shows up as a different final URL. A redirect to a login page means the token was refused.
    const finalUrl = (res.url || '').split('#')[0];
    const redirected = (res as any).redirected === true || (!!finalUrl && finalUrl.replace(/\/$/, '') !== url);
    const loginRedirect = redirected && /\/(login|signin|sign-in|sign_in|auth)\b/i.test(finalUrl);
    return { ok: (res.status === 302 || redirected) && !loginRedirect && res.status < 400, status: res.status, finalUrl, loginRedirect };
}

/** Does this post's public page exist? (A plain GET of your journal; null when unknown.) */
async function pageExists(username: string | undefined, slug: string): Promise<boolean | null> {
    const url = postUrl(username, slug, state.profile.domain);
    if (!url) return null;
    try {
        const res = await fetch(url, { method: 'GET', credentials: 'omit' });
        if (res.status === 404) return false;
        return res.ok ? true : null;
    } catch {
        return null;
    }
}

export type PublishResult = { outcome: 'created' | 'updated'; confirmed: boolean; url?: string };

/**
 * Publish like smolpub.sh: try /posts/save, fall back to /posts/<slug>/update.
 * Posts we already published under this slug go straight to update (one request instead of two).
 */
export async function publishSmolPost(post: SmolPost): Promise<PublishResult> {
    const problem = validate(post);
    if (problem) throw new SmolPubError(problem, 'invalid');
    const token = (await getSmolToken())?.trim();
    if (!token) throw new SmolPubError('Add your Smol Pub token in Smol Pub settings first.', 'auth');

    const { username, domain } = state.profile;
    const fields = { ...payloadOf(post), slug: post.slug };
    const update = () => postForm(`/posts/${encodeURIComponent(post.slug)}/update`, fields, token);
    const save = () => postForm('/posts/save', fields, token);

    const knownOnServer = post.publishedSlug === post.slug;
    let outcome: 'created' | 'updated';
    let attempt: Attempt;
    if (knownOnServer) {
        attempt = await update();
        outcome = 'updated';
        if (!attempt.ok && !attempt.loginRedirect) { attempt = await save(); outcome = 'created'; }
    } else {
        attempt = await save();
        outcome = 'created';
        if (!attempt.ok && !attempt.loginRedirect) { attempt = await update(); outcome = 'updated'; }
    }

    if (attempt.loginRedirect || attempt.status === 401 || attempt.status === 403) {
        throw new SmolPubError('Smol Pub didn’t accept the token. Copy it again from smol.pub → Settings.', 'auth');
    }

    if (attempt.ok) return { outcome, confirmed: true, url: postUrl(username, post.slug, domain) };

    // No redirect either way (the CLI would also have stopped here). If the post's public page
    // exists, smol.pub has *a* version of it, but we can't be sure it's this one: say so.
    const exists = await pageExists(username, post.slug);
    if (exists === true) return { outcome, confirmed: false, url: postUrl(username, post.slug, domain) };
    throw new SmolPubError(`Smol Pub didn’t accept the post (HTTP ${attempt.status}). Check the token and slug, then try again.`, 'rejected');
}

/** Record a successful publish on the local copy. */
export function markPublished(post: SmolPost): SmolPost {
    const now = new Date().toISOString();
    const next: SmolPost = {
        ...post,
        publishedAt: now,
        publishedSlug: post.slug,
        publishedCopy: { title: post.title, slug: post.slug, body: post.body },
    };
    next.publishedHash = fingerprint(next);
    upsertSmolPost(next);
    return next;
}

// ---------------------------------------------------------------- gemtext

export type GemLine =
    | { type: 'h1' | 'h2' | 'h3' | 'text' | 'quote' | 'item'; text: string }
    | { type: 'link'; url: string; label: string }
    | { type: 'pre'; text: string; alt: string }
    | { type: 'blank' };

/** Gemtext (text/gemini) parser: line-oriented, as specified by the Gemini project. */
export function parseGemtext(src: string): GemLine[] {
    const out: GemLine[] = [];
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    let pre: { alt: string; lines: string[] } | null = null;
    for (const line of lines) {
        if (line.startsWith('```')) {
            if (pre) { out.push({ type: 'pre', text: pre.lines.join('\n'), alt: pre.alt }); pre = null; }
            else pre = { alt: line.slice(3).trim(), lines: [] };
            continue;
        }
        if (pre) { pre.lines.push(line); continue; }
        if (line.startsWith('=>')) {
            const m = line.slice(2).trim().match(/^(\S+)(?:\s+(.*))?$/);
            if (m) { out.push({ type: 'link', url: m[1], label: (m[2] || '').trim() }); continue; }
        }
        if (line.startsWith('###')) out.push({ type: 'h3', text: line.slice(3).trim() });
        else if (line.startsWith('##')) out.push({ type: 'h2', text: line.slice(2).trim() });
        else if (line.startsWith('#')) out.push({ type: 'h1', text: line.slice(1).trim() });
        else if (line.startsWith('* ')) out.push({ type: 'item', text: line.slice(2) });
        else if (line.startsWith('>')) out.push({ type: 'quote', text: line.slice(1).trim() });
        else if (!line.trim()) out.push({ type: 'blank' });
        else out.push({ type: 'text', text: line });
    }
    if (pre) out.push({ type: 'pre', text: pre.lines.join('\n'), alt: pre.alt }); // unterminated block
    return out;
}

/** Resolve a gemtext link against the journal (relative links, schemeless //host links). */
export function resolveGemLink(url: string, username?: string, domain?: string): string {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
    if (url.startsWith('//')) return `https:${url}`;
    const base = journalUrl(username, domain) ?? SMOLPUB_HOST;
    return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`;
}

export const isImageLink = (url: string) => /\.(png|jpe?g|gif|webp|avif|svg|bmp)(\?.*)?$/i.test(url);

/** First image linked in a post (for card previews) and a plain-text snippet. */
export function previewGemtext(body: string) {
    const lines = parseGemtext(body);
    const img = lines.find(l => l.type === 'link' && isImageLink(l.url)) as { url: string } | undefined;
    const text = lines
        .map(l => (l.type === 'link' ? (l.label || l.url) : l.type === 'pre' ? '' : l.type === 'blank' ? '' : l.type === 'item' ? `• ${l.text}` : l.text))
        .filter(Boolean)
        .join('\n')
        .slice(0, 420);
    return { text, image: img?.url };
}
