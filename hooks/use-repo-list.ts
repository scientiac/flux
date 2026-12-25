import { Buffer } from 'buffer';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useAppContext } from '../context/AppContext';
import { gh } from '../lib/github';
import { refresh } from '../lib/repo-store';
import { useAppNavigation } from './use-app-navigation';

/** The signed-in user's repositories (cached), plus the shared "open this repo" action. */
export function useRepoList() {
    const { config, cachedRepos, setCachedRepos, updateConfig, updateRepoConfig, showToast } = useAppContext();
    const router = useRouter();
    const { openDashboard } = useAppNavigation();
    const [isFetching, setIsFetching] = useState(false);

    const refreshRepos = useCallback(async () => {
        setIsFetching(true);
        try {
            setCachedRepos(await gh<any[]>('/user/repos?sort=updated&per_page=100'));
        } catch (e: any) {
            console.warn('[repos] fetch failed', e.message);
        } finally {
            setIsFetching(false);
        }
    }, [setCachedRepos]);

    const openRepo = useCallback((repoPath: string) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        const repoConfig = config.repoConfigs?.[repoPath];
        updateConfig({ repo: repoPath, lastOpened: { kind: 'repo', id: repoPath } });

        if (repoConfig) {
            refresh(repoPath, { contentDir: repoConfig.contentDir });
            openDashboard();
            return;
        }

        router.push('/config');
        // Pick up settings committed to the repo by another device, if any.
        (async () => {
            try {
                const data = await gh<any>(`/repos/${repoPath}/contents/flux.json`);
                if (data?.content) {
                    updateRepoConfig(repoPath, JSON.parse(Buffer.from(data.content, 'base64').toString('utf8')));
                    showToast('Settings synced from GitHub', 'success');
                }
            } catch {
                /* no flux.json: configure manually */
            }
        })();
    }, [config.repoConfigs, updateConfig, updateRepoConfig, router, showToast, openDashboard]);

    return { repos: cachedRepos, isFetching, refreshRepos, openRepo };
}
