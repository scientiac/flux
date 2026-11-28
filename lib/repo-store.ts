/**
 * Local-first repository store.
 *
 * Reads:  the whole git tree of a repo is fetched in ONE request (conditional
 *         on its ETag, so an unchanged repo costs nothing) and persisted to
 *         disk. Folder listings are computed locally, so navigation never
 *         waits on the network. File bodies are cached by git blob SHA, which
 *         is content-addressed: a cached body is valid forever.
 * Writes: every change goes into a persisted outbox and is applied to the
 *         local view immediately. A single background worker replays the
 *         outbox against GitHub in order, retrying on network errors and
 *         surviving app restarts.
 */
import { Buffer } from 'buffer';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { blobUrl, encodePath, gh, GitHubError, graphql, rawHeaders } from './github';

// ---------------------------------------------------------------- types

export type TreeEntry = { path: string; type: 'blob' | 'tree'; sha: string; size?: number; localUri?: string };

export type ListItem = {
    name: string;
    path: string;
    sha: string;
    type: 'file' | 'dir';
    _isDir?: boolean;
    size?: number;
    lastModified?: string;
    download_url?: string;
    isPending?: boolean;
};

type OpBase = { id: string; repo: string; message: string; label?: string; attempts: number; createdAt: number };
export type Op =
    | (OpBase & { kind: 'put'; path: string; encoding: 'utf8' | 'base64'; sha?: string; size?: number })
    | (OpBase & { kind: 'delete'; path: string })
    | (OpBase & { kind: 'deleteDir'; path: string })
    | (OpBase & { kind: 'move'; from: string; to: string })
    | (OpBase & { kind: 'moveDir'; from: string; to: string })
    | (OpBase & { kind: 'copy'; from: string; to: string; isDir: boolean });

export type StoreEvent =
    | { type: 'done'; op: Op }
    | { type: 'failed'; op: Op; error: string; content?: string };

type DateInfo = { sha: string; date: string };

type RepoState = {
    base: Map<string, TreeEntry>;
    dates: Record<string, DateInfo>;
    etag?: string;
    syncedAt?: number;
    lastWriteAt: number;
    snapshot: RepoSnapshot;
};

export type RepoSnapshot = {
    repo: string;
    entries: Map<string, TreeEntry>;
    dates: Record<string, DateInfo>;
    pending: Set<string>;
    /** True once we have any data (from disk or network). */
    hasData: boolean;
    /** Timestamp of the last successful network sync, if any. */
    syncedAt?: number;
    syncing: boolean;
};

// ---------------------------------------------------------------- disk

const root = new Directory(Paths.document, 'flux-cache');
const blobDir = new Directory(root, 'blobs');
const outboxDir = new Directory(root, 'outbox');
const ensureDirs = (() => {
    let done = false;
    return () => {
        if (done) return;
        for (const d of [root, blobDir, outboxDir]) if (!d.exists) d.create({ intermediates: true, idempotent: true });
        done = true;
    };
})();

const safe = (repo: string) => repo.replace(/[^a-zA-Z0-9._-]/g, '__');
const treeFile = (repo: string) => new File(root, `${safe(repo)}.tree.json`);
const outboxFile = () => new File(root, 'outbox.json');
const payloadFile = (id: string) => new File(outboxDir, id);
const blobFile = (sha: string) => new File(blobDir, sha);

function readJsonSync<T>(file: File): T | null {
    try {
        return file.exists ? (JSON.parse(file.textSync()) as T) : null;
    } catch {
        return null;
    }
}

function writeJson(file: File, data: unknown) {
    ensureDirs();
    try {
        file.write(JSON.stringify(data));
    } catch (e) {
        console.warn('[repo-store] write failed', file.uri, e);
    }
}

// ---------------------------------------------------------------- state

const repos = new Map<string, RepoState>();
const listeners = new Set<() => void>();
const eventListeners = new Set<(e: StoreEvent) => void>();
const inflight = new Map<string, Promise<void>>();
const syncing = new Set<string>();
let outbox: Op[] = readJsonSync<Op[]>(outboxFile()) ?? [];

const emit = (e: StoreEvent) => eventListeners.forEach(l => l(e));
const notify = () => listeners.forEach(l => l());

function state(repo: string): RepoState {
    let s = repos.get(repo);
    if (!s) {
        const disk = readJsonSync<{ entries: TreeEntry[]; dates: Record<string, DateInfo>; etag?: string; syncedAt?: number }>(treeFile(repo));
        s = {
            base: new Map((disk?.entries ?? []).map(e => [e.path, e])),
            dates: disk?.dates ?? {},
            etag: disk?.etag,
            syncedAt: disk?.syncedAt,
            lastWriteAt: 0,
            snapshot: undefined as unknown as RepoSnapshot,
        };
        s.snapshot = buildSnapshot(repo, s, !!disk);
        repos.set(repo, s);
    }
    return s;
}

function buildSnapshot(repo: string, s: RepoState, hasData: boolean): RepoSnapshot {
    const ops = outbox.filter(o => o.repo === repo);
    const entries = applyOps(s.base, ops);
    const pending = new Set<string>();
    for (const o of ops) {
        if (o.kind === 'move' || o.kind === 'moveDir' || o.kind === 'copy') pending.add(o.to);
        else pending.add(o.path);
    }
    return { repo, entries, dates: s.dates, pending, hasData: hasData || s.base.size > 0 || ops.length > 0, syncedAt: s.syncedAt, syncing: syncing.has(repo) };
}

function refreshSnapshot(repo: string) {
    const s = state(repo);
    s.snapshot = buildSnapshot(repo, s, s.snapshot?.hasData ?? false);
}

const persistTimers = new Map<string, ReturnType<typeof setTimeout>>();
function persistRepo(repo: string) {
    clearTimeout(persistTimers.get(repo));
    persistTimers.set(repo, setTimeout(() => {
        const s = state(repo);
        writeJson(treeFile(repo), { entries: [...s.base.values()], dates: s.dates, etag: s.etag, syncedAt: s.syncedAt });
    }, 400));
}

const persistOutbox = () => writeJson(outboxFile(), outbox);

function changed(repo: string, persist = true) {
    refreshSnapshot(repo);
    if (persist) persistRepo(repo);
    notify();
}

// ---------------------------------------------------------------- tree ops

function rekey(map: Map<string, TreeEntry>, from: string, to: string) {
    const prefix = from + '/';
    for (const [p, e] of [...map]) {
        if (p === from || p.startsWith(prefix)) {
            map.delete(p);
            const np = to + p.slice(from.length);
            map.set(np, { ...e, path: np });
        }
    }
}

function removePrefix(map: Map<string, TreeEntry>, path: string) {
    const prefix = path + '/';
    for (const p of [...map.keys()]) if (p === path || p.startsWith(prefix)) map.delete(p);
}

function applyOp(map: Map<string, TreeEntry>, op: Op) {
    switch (op.kind) {
        case 'put': {
            const localUri = op.encoding === 'base64' ? payloadFile(op.id).uri : undefined;
            map.set(op.path, { path: op.path, type: 'blob', sha: op.sha ?? `pending-${op.id}`, size: op.size, localUri });
            break;
        }
        case 'delete': map.delete(op.path); break;
        case 'deleteDir': removePrefix(map, op.path); break;
        case 'move': {
            const e = map.get(op.from);
            map.delete(op.from);
            if (e) map.set(op.to, { ...e, path: op.to });
            break;
        }
        case 'moveDir': rekey(map, op.from, op.to); break;
        case 'copy': {
            const prefix = op.from + '/';
            for (const [p, e] of [...map]) {
                if (p === op.from || (op.isDir && p.startsWith(prefix))) {
                    const np = op.to + p.slice(op.from.length);
                    map.set(np, { ...e, path: np });
                }
            }
            break;
        }
    }
}

function applyOps(base: Map<string, TreeEntry>, ops: Op[]) {
    if (!ops.length) return base;
    const map = new Map(base);
    for (const op of ops) applyOp(map, op);
    return map;
}

/** Immediate children of `dir` (repo-relative, no leading/trailing slash). Directories are implied by file paths. */
export function listDir(snap: RepoSnapshot, dir: string): ListItem[] {
    const clean = dir.replace(/^\/+|\/+$/g, '');
    const prefix = clean ? clean + '/' : '';
    const out = new Map<string, ListItem>();
    for (const e of snap.entries.values()) {
        if (!e.path.startsWith(prefix)) continue;
        const rest = e.path.slice(prefix.length);
        if (!rest) continue;
        const slash = rest.indexOf('/');
        if (slash === -1) {
            if (e.type === 'tree') {
                out.set(rest, { name: rest, path: e.path, sha: e.sha, type: 'dir', _isDir: true });
            } else {
                out.set(rest, {
                    name: rest,
                    path: e.path,
                    sha: e.sha,
                    type: 'file',
                    size: e.size,
                    lastModified: snap.dates[e.path]?.date,
                    download_url: e.localUri ?? blobUrl(snap.repo, e.sha),
                    isPending: snap.pending.has(e.path),
                });
            }
        } else {
            const name = rest.slice(0, slash);
            if (!out.has(name)) {
                const p = prefix + name;
                out.set(name, { name, path: p, sha: snap.entries.get(p)?.sha ?? '', type: 'dir', _isDir: true });
            }
        }
    }
    return [...out.values()];
}

/** Whether a directory exists in the (optimistic) tree. */
export function dirExists(snap: RepoSnapshot, dir: string) {
    const clean = dir.replace(/^\/+|\/+$/g, '');
    if (!clean) return true;
    const prefix = clean + '/';
    for (const p of snap.entries.keys()) if (p.startsWith(prefix)) return true;
    return false;
}

// ---------------------------------------------------------------- React

export function useRepo(repo: string | null | undefined): RepoSnapshot | null {
    return useSyncExternalStore(
        subscribe,
        () => (repo ? state(repo).snapshot : null),
    );
}

export function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function onStoreEvent(listener: (e: StoreEvent) => void) {
    eventListeners.add(listener);
    return () => { eventListeners.delete(listener); };
}

// ---------------------------------------------------------------- network sync

type RefreshOptions = {
    force?: boolean;
    /** Directory whose markdown files get commit dates and body prefetching. */
    contentDir?: string;
};

const STALE_MS = 15_000;

export function refresh(repo: string, opts: RefreshOptions = {}): Promise<void> {
    const s = state(repo);
    if (!opts.force && s.syncedAt && Date.now() - s.syncedAt < STALE_MS) return Promise.resolve();
    const existing = inflight.get(repo);
    if (existing) return existing;

    const run = (async () => {
        syncing.add(repo);
        changed(repo, false);
        const startedAt = Date.now();
        try {
            const res = await gh<Response>(`/repos/${repo}/git/trees/HEAD?recursive=1`, {
                raw: true,
                headers: s.etag && s.base.size ? { 'If-None-Match': s.etag } : {},
            });
            if (res.status !== 304) {
                const json = await res.json();
                // A write finished while we were fetching: this tree may predate it.
                if (s.lastWriteAt > startedAt) {
                    setTimeout(() => refresh(repo, { ...opts, force: true }), 1500);
                    return;
                }
                s.base = new Map((json.tree as any[]).map(e => [e.path, { path: e.path, type: e.type === 'tree' ? 'tree' : 'blob', sha: e.sha, size: e.size }]));
                s.etag = res.headers.get('etag') ?? undefined;
            }
            s.syncedAt = Date.now();
            changed(repo);
        } catch (e) {
            // 409: empty repository (no commits yet).
            if (e instanceof GitHubError && (e.status === 409 || e.status === 404)) {
                s.base = new Map();
                s.syncedAt = Date.now();
                changed(repo);
            } else {
                console.warn('[repo-store] refresh failed', repo, (e as Error).message);
            }
        } finally {
            syncing.delete(repo);
            changed(repo, false);
        }

        if (opts.contentDir !== undefined) {
            // Fire and forget: these only enrich the cache.
            refreshDates(repo, opts.contentDir).catch(e => console.warn('[repo-store] dates failed', e.message));
            prefetchBodies(repo, opts.contentDir);
        }
        runWorker();
    })().finally(() => inflight.delete(repo));

    inflight.set(repo, run);
    return run;
}

const isMarkdown = (p: string) => /\.(md|markdown)$/i.test(p);

function filesUnder(snap: RepoSnapshot, dir: string) {
    const clean = dir.replace(/^\/+|\/+$/g, '');
    const prefix = clean ? clean + '/' : '';
    return [...snap.entries.values()].filter(e => e.type === 'blob' && e.path.startsWith(prefix) && isMarkdown(e.path) && !e.sha.startsWith('pending-'));
}

/** Last-commit dates for every changed markdown file, in batched GraphQL queries instead of one REST call per file. */
async function refreshDates(repo: string, contentDir: string) {
    const s = state(repo);
    const todo = filesUnder(s.snapshot, contentDir).filter(e => s.dates[e.path]?.sha !== e.sha);
    if (!todo.length) return;
    const [owner, name] = repo.split('/');
    for (let i = 0; i < todo.length; i += 50) {
        const batch = todo.slice(i, i + 50);
        const fields = batch.map((e, j) => `f${j}: history(first: 1, path: ${JSON.stringify(e.path)}) { nodes { committedDate } }`).join('\n');
        const data = await graphql<any>(
            `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { defaultBranchRef { target { ... on Commit { ${fields} } } } } }`,
            { owner, name },
        );
        const target = data?.repository?.defaultBranchRef?.target ?? {};
        batch.forEach((e, j) => {
            const date = target[`f${j}`]?.nodes?.[0]?.committedDate;
            if (date) s.dates[e.path] = { sha: e.sha, date };
        });
        changed(repo);
    }
}

/** Download bodies of markdown posts in the background so opening any post is instant. */
async function prefetchBodies(repo: string, contentDir: string) {
    const queue = filesUnder(state(repo).snapshot, contentDir)
        .filter(e => (e.size ?? 0) < 512 * 1024 && !blobFile(e.sha).exists);
    const worker = async () => {
        for (let e = queue.shift(); e; e = queue.shift()) {
            try {
                await fetchBlob(repo, e.sha);
            } catch {
                /* best effort */
            }
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
}

// ---------------------------------------------------------------- file bodies

const memBodies = new Map<string, string>();
function remember(sha: string, text: string) {
    memBodies.delete(sha);
    memBodies.set(sha, text);
    if (memBodies.size > 150) memBodies.delete(memBodies.keys().next().value!);
}

// Bodies aren't part of the tree snapshot; this lets lists showing previews re-render as
// prefetched bodies arrive (batched so a big prefetch doesn't re-render per file).
let bodiesVersion = 0;
const bodyListeners = new Set<() => void>();
let bodyNotifyTimer: ReturnType<typeof setTimeout> | undefined;
function bodiesChanged() {
    if (bodyNotifyTimer) return;
    bodyNotifyTimer = setTimeout(() => {
        bodyNotifyTimer = undefined;
        bodiesVersion++;
        bodyListeners.forEach(l => l());
    }, 250);
}
export function useBodiesVersion() {
    return useSyncExternalStore(
        l => { bodyListeners.add(l); return () => { bodyListeners.delete(l); }; },
        () => bodiesVersion,
    );
}

const requestedBodies = new Set<string>();
/** Download a body in the background if it isn't cached yet (deduplicated). Previews call this. */
export function requestBody(repo: string, sha: string) {
    if (sha.startsWith('pending-') || requestedBodies.has(sha) || memBodies.has(sha)) return;
    requestedBodies.add(sha);
    fetchBlob(repo, sha).catch(() => requestedBodies.delete(sha));
}

/** Cached body for a blob SHA, or null if not downloaded yet. Synchronous. */
export function peekBody(sha: string): string | null {
    return sha.startsWith('pending-') ? null : readBodySync(sha);
}

function cacheBody(sha: string, text: string) {
    remember(sha, text);
    bodiesChanged();
    ensureDirs();
    try {
        blobFile(sha).write(text);
    } catch (e) {
        console.warn('[repo-store] body cache write failed', e);
    }
}

function readBodySync(sha: string): string | null {
    const mem = memBodies.get(sha);
    if (mem !== undefined) return mem;
    try {
        const f = blobFile(sha);
        if (!f.exists) return null;
        const text = f.textSync();
        remember(sha, text);
        return text;
    } catch {
        return null;
    }
}

async function fetchBlob(repo: string, sha: string): Promise<string> {
    const res = await gh<Response>(blobUrl(repo, sha), { raw: true, headers: rawHeaders(null) });
    const text = await res.text();
    cacheBody(sha, text);
    return text;
}

export type Body = { content: string; sha: string };

/** Synchronous cache lookup: the editor uses this to render the first frame with content. */
export function peekContent(repo: string, path: string): Body | null {
    const entry = state(repo).snapshot.entries.get(path);
    if (!entry || entry.type !== 'blob') return null;
    const content = readBodySync(entry.sha);
    return content === null ? null : { content, sha: entry.sha };
}

/** Cache first, network second. */
export async function loadContent(repo: string, path: string): Promise<Body> {
    const cached = peekContent(repo, path);
    if (cached) return cached;
    const entry = state(repo).snapshot.entries.get(path);
    if (entry && entry.type === 'blob' && !entry.sha.startsWith('pending-')) {
        return { content: await fetchBlob(repo, entry.sha), sha: entry.sha };
    }
    // Tree not synced yet (or file newer than our tree): ask the contents API.
    const data = await gh<any>(`/repos/${repo}/contents/${encodePath(path)}`);
    const content = Buffer.from(data.content, 'base64').toString('utf8');
    cacheBody(data.sha, content);
    return { content, sha: data.sha };
}

/** The git blob SHA of a text file, so optimistic entries already carry their final SHA. */
async function gitBlobSha(text: string) {
    const len = Buffer.byteLength(text, 'utf8');
    return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA1, `blob ${len}\0${text}`);
}

// ---------------------------------------------------------------- writes (optimistic)

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function enqueue(op: Op) {
    outbox.push(op);
    persistOutbox();
    changed(op.repo, false);
    runWorker();
}

/** Create or update a text file. Visible locally (list + body cache) before this resolves. */
export async function putText(repo: string, path: string, content: string, message: string, label?: string) {
    const id = newId();
    const sha = await gitBlobSha(content);
    cacheBody(sha, content);
    ensureDirs();
    payloadFile(id).write(content);
    state(repo).dates[path] = { sha, date: new Date().toISOString() };
    enqueue({ id, repo, kind: 'put', path, encoding: 'utf8', sha, size: Buffer.byteLength(content, 'utf8'), message, label, attempts: 0, createdAt: Date.now() });
}

/** Upload a local file (image, etc). It shows up immediately, rendered from the local copy. */
export function putFile(repo: string, path: string, localUri: string, message: string, label?: string) {
    const id = newId();
    ensureDirs();
    const src = new File(localUri);
    src.copySync(payloadFile(id));
    enqueue({ id, repo, kind: 'put', path, encoding: 'base64', size: src.size ?? undefined, message, label, attempts: 0, createdAt: Date.now() });
}

export function removeFile(repo: string, path: string, message: string, label?: string) {
    enqueue({ id: newId(), repo, kind: 'delete', path, message, label, attempts: 0, createdAt: Date.now() });
}

export function removeDir(repo: string, path: string, message: string, label?: string) {
    enqueue({ id: newId(), repo, kind: 'deleteDir', path, message, label, attempts: 0, createdAt: Date.now() });
}

export function moveFile(repo: string, from: string, to: string, message: string, label?: string) {
    const dates = state(repo).dates;
    if (dates[from]) dates[to] = dates[from];
    enqueue({ id: newId(), repo, kind: 'move', from, to, message, label, attempts: 0, createdAt: Date.now() });
}

/** Copy a file or folder in one commit (the new path points at the same git object; no download). */
export function copyPath(repo: string, from: string, to: string, isDir: boolean, message: string, label?: string) {
    enqueue({ id: newId(), repo, kind: 'copy', from, to, isDir, message, label, attempts: 0, createdAt: Date.now() });
}

export function moveDir(repo: string, from: string, to: string, message: string, label?: string) {
    enqueue({ id: newId(), repo, kind: 'moveDir', from, to, message, label, attempts: 0, createdAt: Date.now() });
}

export function pendingCount(repo?: string) {
    return repo ? outbox.filter(o => o.repo === repo).length : outbox.length;
}

// ---------------------------------------------------------------- worker

let workerRunning = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

export async function runWorker() {
    if (workerRunning) return;
    workerRunning = true;
    clearTimeout(retryTimer);
    try {
        while (outbox.length) {
            const op = outbox[0];
            try {
                await execute(op);
                outbox.shift();
                dropPayload(op);
                persistOutbox();
                state(op.repo).lastWriteAt = Date.now();
                changed(op.repo);
                emit({ type: 'done', op });
            } catch (e: any) {
                const err = e instanceof GitHubError ? e : new GitHubError(e?.message ?? String(e), 0);
                if (err.retryable && op.attempts < 8) {
                    op.attempts++;
                    persistOutbox();
                    retryTimer = setTimeout(runWorker, Math.min(60_000, 2_000 * 2 ** op.attempts));
                    return;
                }
                // Permanent failure: drop it, revert the optimistic change, hand the content back.
                const content = op.kind === 'put' && op.encoding === 'utf8' ? readPayloadText(op) : undefined;
                outbox.shift();
                dropPayload(op);
                persistOutbox();
                changed(op.repo);
                emit({ type: 'failed', op, error: err.message, content });
            }
        }
    } finally {
        workerRunning = false;
    }
}

function readPayloadText(op: Op) {
    try {
        return payloadFile(op.id).textSync();
    } catch {
        return undefined;
    }
}

function dropPayload(op: Op) {
    try {
        const f = payloadFile(op.id);
        if (f.exists) f.delete();
    } catch {
        /* ignore */
    }
}

const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** Fresh SHA of a path straight from GitHub (the local tree may be stale). */
async function remoteSha(repo: string, path: string): Promise<{ sha: string; type: string } | null> {
    try {
        const listing = await gh<any[]>(`/repos/${repo}/contents/${encodePath(parentOf(path))}`, { headers: { 'Cache-Control': 'no-cache' } });
        const hit = Array.isArray(listing) ? listing.find(i => i.path === path) : null;
        return hit ? { sha: hit.sha, type: hit.type } : null;
    } catch (e) {
        if (e instanceof GitHubError && e.status === 404) return null;
        throw e;
    }
}

async function execute(op: Op) {
    const s = state(op.repo);
    switch (op.kind) {
        case 'put': {
            const payload = payloadFile(op.id);
            const content = op.encoding === 'utf8' ? Buffer.from(payload.textSync(), 'utf8').toString('base64') : await payload.base64();
            const put = (sha?: string) => gh<any>(`/repos/${op.repo}/contents/${encodePath(op.path)}`, {
                method: 'PUT',
                body: { message: op.message, content, ...(sha ? { sha } : {}) },
            });
            let res;
            try {
                res = await put(s.base.get(op.path)?.sha);
            } catch (e) {
                // 409/422: our SHA is stale or missing; fetch the real one and retry once.
                if (!(e instanceof GitHubError) || (e.status !== 409 && e.status !== 422)) throw e;
                res = await put((await remoteSha(op.repo, op.path))?.sha);
            }
            const sha = res.content.sha as string;
            s.base.set(op.path, { path: op.path, type: 'blob', sha, size: res.content.size });
            s.dates[op.path] = { sha, date: res.commit?.committer?.date ?? new Date().toISOString() };
            if (op.encoding === 'utf8' && sha !== op.sha) {
                const text = readPayloadText(op);
                if (text !== undefined) cacheBody(sha, text);
            }
            return;
        }
        case 'delete': {
            const del = (sha: string) => gh(`/repos/${op.repo}/contents/${encodePath(op.path)}`, { method: 'DELETE', body: { message: op.message, sha } });
            const known = s.base.get(op.path)?.sha;
            try {
                if (!known) throw new GitHubError('unknown sha', 409);
                await del(known);
            } catch (e) {
                if (!(e instanceof GitHubError) || (e.status !== 409 && e.status !== 422 && e.status !== 404)) throw e;
                const fresh = await remoteSha(op.repo, op.path);
                if (fresh) await del(fresh.sha); // else: already gone, which is what we wanted
            }
            s.base.delete(op.path);
            delete s.dates[op.path];
            return;
        }
        case 'deleteDir':
            await commitTree(op.repo, op.message, [{ path: op.path, mode: '040000', type: 'tree', sha: null }]);
            removePrefix(s.base, op.path);
            return;
        case 'copy': {
            const fresh = await remoteSha(op.repo, op.from);
            if (!fresh) throw new GitHubError(`${op.from} no longer exists`, 404);
            await commitTree(op.repo, op.message, [{ path: op.to, mode: op.isDir ? '040000' : '100644', type: op.isDir ? 'tree' : 'blob', sha: fresh.sha }]);
            applyOp(s.base, op);
            return;
        }
        case 'move':
        case 'moveDir': {
            const fresh = await remoteSha(op.repo, op.from);
            if (!fresh) throw new GitHubError(`${op.from} no longer exists`, 404);
            const mode = op.kind === 'move' ? '100644' : '040000';
            const type = op.kind === 'move' ? 'blob' : 'tree';
            // One commit, no content download: point the new path at the existing object.
            await commitTree(op.repo, op.message, [
                { path: op.from, mode, type, sha: null },
                { path: op.to, mode, type, sha: fresh.sha },
            ]);
            if (op.kind === 'move') {
                const e = s.base.get(op.from);
                s.base.delete(op.from);
                s.base.set(op.to, { ...(e ?? { type: 'blob' as const }), path: op.to, sha: fresh.sha });
            } else {
                rekey(s.base, op.from, op.to);
            }
            return;
        }
    }
}

const branches = new Map<string, string>();

async function commitTree(repo: string, message: string, tree: { path: string; mode: string; type: string; sha: string | null }[], retry = true) {
    let branch = branches.get(repo);
    if (!branch) {
        branch = (await gh<any>(`/repos/${repo}`)).default_branch as string;
        branches.set(repo, branch);
    }
    const head = await gh<any>(`/repos/${repo}/branches/${encodeURIComponent(branch)}`, { headers: { 'Cache-Control': 'no-cache' } });
    const newTree = await gh<any>(`/repos/${repo}/git/trees`, { method: 'POST', body: { base_tree: head.commit.commit.tree.sha, tree } });
    const commit = await gh<any>(`/repos/${repo}/git/commits`, { method: 'POST', body: { message, tree: newTree.sha, parents: [head.commit.sha] } });
    try {
        await gh(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: { sha: commit.sha } });
    } catch (e) {
        // Someone else pushed in between (not a fast-forward): rebuild on the new head once.
        if (retry && e instanceof GitHubError && e.status === 422) return commitTree(repo, message, tree, false);
        throw e;
    }
}

// ---------------------------------------------------------------- lifecycle

/** Wipe every cached repo and pending write (used by "reset app"). */
export function clearAll() {
    outbox = [];
    repos.clear();
    memBodies.clear();
    try {
        if (root.exists) root.delete();
    } catch {
        /* ignore */
    }
    notify();
}

AppState.addEventListener('change', s => {
    if (s === 'active') runWorker();
});

// Resume writes left over from a previous session.
setTimeout(runWorker, 1500);
