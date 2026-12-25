import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AppToast from '../components/AppToast';
import { clearAll as clearRepoStore, onStoreEvent, refresh as refreshRepo } from '../lib/repo-store';

interface RepoConfig {
    contentDir: string;
    useStaticFolder?: boolean;
    staticDir: string;
    assetsDir: string;
    postTemplate: string;
    siteUrl?: string;
    /** Your own line under the site's name on the site list. */
    description?: string;
    showAdvancedFiles?: boolean;
    syncSettingsToGitHub?: boolean;
    sortBy?: 'alphabetical' | 'recency';
}

interface AppConfig {
    repo: string | null;
    repoConfigs: { [repoPath: string]: RepoConfig };
    /** Tracks the last opened site across GitHub repos and SFTP servers for the hero card. */
    lastOpened?: { kind: 'repo' | 'sftp'; id: string };
}

export interface Draft {
    id: string;
    title: string;
    content: string;
    lastModified: string;
    repoPath: string;
    dirPath?: string;
    /** Set when the draft holds unpublished edits to an existing post (repo path of that post). */
    sourcePath?: string;
}

export interface AppContextType {
    config: AppConfig;
    updateConfig: (newConfig: Partial<AppConfig>) => void;
    updateRepoConfig: (repoPath: string, repoConfig: Partial<RepoConfig>) => void;
    removeRepoConfig: (repoPath: string) => Promise<void>;
    resetConfig: () => Promise<void>;
    isConfigLoading: boolean;
    hasAutoRedirected: boolean;
    setHasAutoRedirected: (val: boolean) => void;
    // Decoupled Caches
    cachedRepos: any[];
    setCachedRepos: (repos: any[]) => Promise<void>;
    localDrafts: Draft[];
    saveDraft: (draft: Draft) => Promise<void>;
    deleteDraft: (draftId: string) => Promise<void>;
    showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const STORAGE_KEY = 'flux_settings_v3';
const REPO_CACHE_KEY = 'flux_cache_repos';
const DRAFTS_KEY = 'flux_local_drafts';

const DEFAULT_REPO_CONFIG: RepoConfig = {
    contentDir: 'content/posts',
    useStaticFolder: true,
    staticDir: 'static',
    assetsDir: 'assets',
    postTemplate: "---\ntitle: {{title}}\ndate: {{date}}\ndraft: true\n---\n\n",
    syncSettingsToGitHub: true,
    sortBy: 'alphabetical'
};

const DEFAULT_CONFIG: AppConfig = {
    repo: null,
    repoConfigs: {},
};

export function AppProvider({ children }: { children: React.ReactNode }) {
    const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
    const [isConfigLoading, setIsConfigLoading] = useState(true);
    const [hasAutoRedirected, setHasAutoRedirected] = useState(false);
    const [cachedRepos, setCachedReposInternal] = useState<any[]>([]);
    const [localDrafts, setLocalDrafts] = useState<Draft[]>([]);
    const [toast, setToast] = useState({ visible: false, message: '', type: 'info' as 'success' | 'error' | 'info' });

    const settingsPendingSave = useRef<boolean>(false);

    // Initial Load - Settings & Repos
    useEffect(() => {
        const init = async () => {
            try {
                const [storedSettings, storedRepos, storedDrafts] = await Promise.all([
                    AsyncStorage.getItem(STORAGE_KEY),
                    AsyncStorage.getItem(REPO_CACHE_KEY),
                    AsyncStorage.getItem(DRAFTS_KEY),
                ]);

                if (storedSettings) setConfig(JSON.parse(storedSettings));
                if (storedRepos) setCachedReposInternal(JSON.parse(storedRepos));
                if (storedDrafts) setLocalDrafts(JSON.parse(storedDrafts));

            } catch (e) {
                console.error('[AppContext] Init failed', e);
            } finally {
                setIsConfigLoading(false);
            }
        };
        init();
    }, []);

    // Debounced Settings Persistence
    useEffect(() => {
        if (isConfigLoading || !settingsPendingSave.current) return;
        const timer = setTimeout(async () => {
            try {
                await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(config));
                settingsPendingSave.current = false;
                console.log('[AppContext] Settings persisted');
            } catch (e) {
                console.error('[AppContext] Settings save failed', e);
            }
        }, 800);
        return () => clearTimeout(timer);
    }, [config, isConfigLoading]);

    const updateConfig = useCallback((newFields: Partial<AppConfig>) => {
        settingsPendingSave.current = true;
        setConfig(prev => ({ ...prev, ...newFields }));
    }, []);

    const updateRepoConfig = useCallback((repoPath: string, repoConfig: Partial<RepoConfig>) => {
        settingsPendingSave.current = true;
        setConfig(prev => ({
            ...prev,
            repoConfigs: {
                ...prev.repoConfigs,
                [repoPath]: { ...(prev.repoConfigs[repoPath] || DEFAULT_REPO_CONFIG), ...repoConfig }
            }
        }));
    }, []);

    const removeRepoConfig = useCallback(async (repoPath: string) => {
        settingsPendingSave.current = true;
        setConfig(prev => {
            const newConfigs = { ...prev.repoConfigs };
            delete newConfigs[repoPath];
            return {
                ...prev,
                repo: prev.repo === repoPath ? null : prev.repo,
                repoConfigs: newConfigs,
            };
        });
        try {
            // Remove drafts for this repo
            setLocalDrafts(prev => {
                const updated = prev.filter(d => d.repoPath !== repoPath);
                AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(updated));
                return updated;
            });
        } catch (e) {
            console.error('[AppContext] Failed to clear repo data', e);
        }
    }, []);

    const setCachedRepos = useCallback(async (repos: any[]) => {
        setCachedReposInternal(repos);
        try {
            await AsyncStorage.setItem(REPO_CACHE_KEY, JSON.stringify(repos));
        } catch (e) {
            console.error('[AppContext] Repo cache failed', e);
        }
    }, []);

    const saveDraft = useCallback(async (draft: Draft) => {
        setLocalDrafts(prev => {
            const index = prev.findIndex(d => d.id === draft.id);
            let updated;
            if (index > -1) {
                updated = [...prev];
                updated[index] = draft;
            } else {
                updated = [draft, ...prev];
            }
            AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(updated));
            return updated;
        });
    }, []);

    const deleteDraft = useCallback(async (draftId: string) => {
        setLocalDrafts(prev => {
            const updated = prev.filter(d => d.id !== draftId);
            AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(updated));
            return updated;
        });
    }, []);

    const dismissToast = useCallback(() => {
        setToast(prev => ({ ...prev, visible: false }));
    }, []);

    const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
        setToast({ visible: true, message, type });
    }, []);

    const resetConfig = useCallback(async () => {
        setConfig(DEFAULT_CONFIG);
        setCachedReposInternal([]);
        clearRepoStore();
        const keys = await AsyncStorage.getAllKeys();
        const toDelete = keys.filter(k => k.startsWith('flux_'));
        await AsyncStorage.multiRemove(toDelete);
    }, []);

    // Background sync results from the repo store.
    useEffect(() => onStoreEvent(e => {
        if (e.type === 'done') {
            if (e.op.label) showToast(e.op.label, 'success');
            return;
        }
        // A publish that GitHub rejected must never lose the text: keep it as a local draft.
        if (e.op.kind === 'put' && e.content !== undefined) {
            const name = e.op.path.split('/').pop()?.replace(/\.(md|markdown)$/i, '') || 'Recovered post';
            saveDraft({ id: Date.now().toString(), title: name, content: e.content, lastModified: new Date().toISOString(), repoPath: e.op.repo });
            showToast(`Publish failed (${e.error}). Saved as a draft.`, 'error');
        } else {
            showToast(`Sync failed: ${e.error}`, 'error');
        }
    }), [saveDraft, showToast]);

    // Warm every configured site's tree in the background so switching sites is instant.
    useEffect(() => {
        if (isConfigLoading) return;
        for (const [repo, rc] of Object.entries(config.repoConfigs)) refreshRepo(repo, { contentDir: rc.contentDir });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConfigLoading]);

    const contextValue = useMemo(() => ({
        config,
        updateConfig,
        updateRepoConfig,
        removeRepoConfig,
        resetConfig,
        isConfigLoading,
        hasAutoRedirected,
        setHasAutoRedirected,
        cachedRepos,
        setCachedRepos,
        localDrafts,
        saveDraft,
        deleteDraft,
        showToast
    }), [config, isConfigLoading, hasAutoRedirected, cachedRepos, localDrafts, showToast]);

    return (
        <AppContext.Provider value={contextValue}>
            {children}
            <AppToast
                visible={toast.visible}
                message={toast.message}
                type={toast.type}
                onDismiss={dismissToast}
            />
        </AppContext.Provider>
    );
}

export function useAppContext() {
    const context = useContext(AppContext);
    if (!context) {
        throw new Error('useAppContext must be used within an AppProvider');
    }
    return context;
}
