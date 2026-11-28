import * as SecureStore from 'expo-secure-store';

/** Thin GitHub REST/GraphQL client. The token is read from SecureStore once and kept in memory. */

export const TOKEN_KEY = 'github_access_token';
const API = 'https://api.github.com';

let tokenCache: string | null | undefined;

export async function getToken(): Promise<string | null> {
    if (tokenCache === undefined) tokenCache = await SecureStore.getItemAsync(TOKEN_KEY);
    return tokenCache;
}

/** Call after login/logout so the next request re-reads SecureStore. */
export function resetTokenCache() {
    tokenCache = undefined;
}

export class GitHubError extends Error {
    constructor(message: string, readonly status: number) {
        super(message);
    }
    /** Network failures, rate limits and 5xx are worth retrying; other 4xx are not. */
    get retryable() {
        return this.status === 0 || this.status === 429 || this.status >= 500 || this.status === 403;
    }
}

type RequestOptions = {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    /** Return the raw Response instead of parsed JSON (for 304 / raw media). */
    raw?: boolean;
};

export async function gh<T = any>(path: string, { method = 'GET', body, headers = {}, raw }: RequestOptions = {}): Promise<T> {
    const token = await getToken();
    let res: Response;
    try {
        res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
            method,
            headers: {
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                ...headers,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
    } catch (e: any) {
        throw new GitHubError(e?.message || 'Network request failed', 0);
    }
    if (raw) {
        if (!res.ok && res.status !== 304) throw new GitHubError(await errorMessage(res), res.status);
        return res as unknown as T;
    }
    if (!res.ok) throw new GitHubError(await errorMessage(res), res.status);
    if (res.status === 204) return undefined as T;
    return res.json();
}

async function errorMessage(res: Response) {
    try {
        const data = await res.json();
        return data?.message || `GitHub ${res.status}`;
    } catch {
        return `GitHub ${res.status}`;
    }
}

export async function graphql<T = any>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const data = await gh<{ data: T; errors?: { message: string }[] }>('/graphql', { method: 'POST', body: { query, variables } });
    if (data.errors?.length && !data.data) throw new GitHubError(data.errors[0].message, 422);
    return data.data;
}

/** Encode each path segment, keeping the slashes. */
export const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** Stable, content-addressed URL for a blob: perfect cache key for images. Needs `rawHeaders`. */
export const blobUrl = (repo: string, sha: string) => `${API}/repos/${repo}/git/blobs/${sha}`;

export function rawHeaders(token: string | null): Record<string, string> {
    return {
        Accept: 'application/vnd.github.raw',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
}
