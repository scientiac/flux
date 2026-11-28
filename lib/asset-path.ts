import { blobUrl, encodePath } from './github';
import type { RepoSnapshot } from './repo-store';

type SiteConfig = { staticDir: string; assetsDir: string; useStaticFolder?: boolean } | null | undefined;

/** Where a markdown image `src` lives in the repo (null for external URLs). */
export function resolveAssetRepoPath(src: string, repoConfig: SiteConfig): string | null {
    if (/^(https?:)?\/\//i.test(src) || src.startsWith('data:')) return null;
    const clean = src.replace(/^\.?\/+/, '');
    if (!repoConfig) return clean;
    const assetsPath = repoConfig.assetsDir.replace(/^\/+|\/+$/g, '');
    const staticPath = repoConfig.useStaticFolder !== false ? repoConfig.staticDir.replace(/^\/+|\/+$/g, '') : '';
    if (!clean.includes('/')) return [staticPath, assetsPath, clean].filter(Boolean).join('/');
    const firstAssets = assetsPath.split('/').filter(Boolean)[0];
    if (firstAssets && clean.split('/')[0] === firstAssets) return [staticPath, clean].filter(Boolean).join('/');
    return clean;
}

/**
 * An image source for `src`: the local copy of a pending upload, the content-addressed blob
 * (cached on disk forever), or the external URL. GitHub auth headers are only attached to
 * GitHub API URLs, never sent to third-party hosts.
 */
export function imageSource(src: string, repo: string, snap: RepoSnapshot | null, repoConfig: SiteConfig, githubHeaders: Record<string, string>) {
    const repoPath = resolveAssetRepoPath(src, repoConfig);
    if (repoPath === null) return { uri: src.startsWith('//') ? `https:${src}` : src };
    const path = repoPath.replace(/\/+/g, '/');
    const entry = snap?.entries.get(path);
    if (entry?.localUri) return { uri: entry.localUri };
    if (entry && !entry.sha.startsWith('pending-')) return { uri: blobUrl(repo, entry.sha), headers: githubHeaders };
    return { uri: `https://api.github.com/repos/${repo}/contents/${encodePath(path)}`, headers: githubHeaders };
}
