import { useFocusEffect, useRouter } from 'expo-router';
import * as ExpoSplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { Button, IconButton, Menu, Portal, Text, useTheme } from 'react-native-paper';
import TopBar from '../components/TopBar';
import ConfirmDialog from '../components/ConfirmDialog';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import PressableScale from '../components/expressive/PressableScale';
import { useRepo } from '../lib/repo-store';
import { Shape } from '../constants/theme';
import { useAppContext } from '../context/AppContext';
import { useGitHubAuth } from '../hooks/use-github-auth';
import { useRepoList } from '../hooks/use-repo-list';
import { loadSftpAccounts, useSftpAccounts } from '../src/sftp/store';
import type { SftpAccount } from '../src/sftp/types';

// GitHub OAuth App credentials. The app's "Authorization callback URL" must
// equal the redirect URI logged by useGitHubAuth: exp://... while testing in
// Expo Go, flux:// for the installed APK.
const GITHUB_CLIENT_ID = 'Ov23liyp3zLl9TB1Clwd';
const GITHUB_CLIENT_SECRET = 'a03efac4eac7ca537543b68343a8bee65b6cb10b';

/** One site: centred text, live post/draft counts, tonal colour per position. The last-opened site is the hero. */
function SiteCard({ site, index, hero, description, onOpen, onLongPress }: { site: string; index: number; hero: boolean; description?: string; onOpen: () => void; onLongPress: () => void }) {
    const theme = useTheme();
    const { config, localDrafts } = useAppContext();
    const snap = useRepo(site);
    const rc = config.repoConfigs[site];
    const [owner, name] = site.split('/');
    const url = rc?.siteUrl?.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');

    const posts = useMemo(() => {
        if (!snap || !rc) return null;
        const prefix = rc.contentDir.replace(/^\/+|\/+$/g, '') + '/';
        let n = 0;
        for (const e of snap.entries.values()) if (e.type === 'blob' && e.path.startsWith(prefix) && /\.(md|markdown)$/i.test(e.path)) n++;
        return snap.hasData ? n : null;
    }, [snap, rc]);
    const drafts = localDrafts.filter(d => d.repoPath === site).length;

    // Rotate tonal roles so a list of sites doesn't look monotone.
    const tones = [
        [theme.colors.secondaryContainer, theme.colors.onSecondaryContainer],
        [theme.colors.tertiaryContainer, theme.colors.onTertiaryContainer],
    ];
    const [bg, fg] = hero ? [theme.colors.primaryContainer, theme.colors.onPrimaryContainer] : tones[index % 2];
    const stats = [posts !== null ? `${posts} post${posts === 1 ? '' : 's'}` : null, drafts ? `${drafts} draft${drafts === 1 ? '' : 's'}` : null].filter(Boolean).join('  ·  ');

    return (
        <Animated.View entering={FadeInDown.delay(80 + index * 70).springify().damping(18).stiffness(180)}>
            <PressableScale onPress={onOpen} onLongPress={onLongPress} style={[styles.siteCard, { backgroundColor: bg }, hero && styles.heroCard]}>
                <View style={[styles.siteInner, hero && { paddingVertical: 32 }]}>
                    <Text variant={hero ? 'headlineSmall' : 'titleLarge'} numberOfLines={1} style={{ color: fg, fontWeight: '800', textAlign: 'center' }}>
                        {url || name}
                    </Text>
                    <Text variant="bodyMedium" numberOfLines={2} style={{ color: fg, opacity: 0.72, textAlign: 'center' }}>
                        {rc?.description || (url ? site : (description || owner))}
                    </Text>
                    {stats ? (
                        <View style={[styles.statsPill, { backgroundColor: theme.colors.elevation.level1 }]}>
                            <Text variant="labelMedium" style={{ color: theme.colors.onSurface, fontWeight: '600' }}>{stats}</Text>
                        </View>
                    ) : null}
                    {hero && (
                        <View style={[styles.continuePill, { backgroundColor: theme.colors.primary }]}>
                            <Text variant="labelLarge" style={{ color: theme.colors.onPrimary, fontWeight: '700' }}>Continue Writing</Text>
                        </View>
                    )}
                </View>
            </PressableScale>
        </Animated.View>
    );
}

/** One SFTP / pubnix server card styled identically to GitHub site cards. */
function SftpSiteCard({ account, index, hero, onOpen, onLongPress }: { account: SftpAccount; index: number; hero: boolean; onOpen: () => void; onLongPress: () => void }) {
    const theme = useTheme();
    const tones = [
        [theme.colors.secondaryContainer, theme.colors.onSecondaryContainer],
        [theme.colors.tertiaryContainer, theme.colors.onTertiaryContainer],
    ];
    const [bg, fg] = hero ? [theme.colors.primaryContainer, theme.colors.onPrimaryContainer] : tones[index % 2];
    const subtitle = account.capsuleUrl?.replace(/^(?:gemini|gopher|spartan|https?):\/\//i, '').replace(/\/+$/, '') || `${account.username}@${account.host}`;

    return (
        <Animated.View entering={FadeInDown.delay(80 + index * 70).springify().damping(18).stiffness(180)}>
            <PressableScale onPress={onOpen} onLongPress={onLongPress} style={[styles.siteCard, { backgroundColor: bg }, hero && styles.heroCard]}>
                <View style={[styles.siteInner, hero && { paddingVertical: 32 }]}>
                    <Text variant={hero ? 'headlineSmall' : 'titleLarge'} numberOfLines={1} style={{ color: fg, fontWeight: '800', textAlign: 'center' }}>
                        {account.label || account.host}
                    </Text>
                    <Text variant="bodyMedium" numberOfLines={1} style={{ color: fg, opacity: 0.72, textAlign: 'center' }}>
                        {subtitle}
                    </Text>
                    <View style={[styles.statsPill, { backgroundColor: theme.colors.elevation.level1 }]}>
                        <Text variant="labelMedium" style={{ color: theme.colors.onSurface, fontWeight: '600' }}>
                            SFTP
                        </Text>
                    </View>
                    {hero && (
                        <View style={[styles.continuePill, { backgroundColor: theme.colors.primary }]}>
                            <Text variant="labelLarge" style={{ color: theme.colors.onPrimary, fontWeight: '700' }}>Continue Writing</Text>
                        </View>
                    )}
                </View>
            </PressableScale>
        </Animated.View>
    );
}

/**
 * Launch screen.
 *  - signed out & no SFTP servers: connect GitHub or add an SFTP / pubnix server
 *  - signed in or has SFTP servers: site chooser showing GitHub repos + SFTP servers
 */
export default function Index() {
    const theme = useTheme();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { config, isConfigLoading, cachedRepos, showToast, updateConfig } = useAppContext();
    const { token, isLoading: isAuthLoading, error, login, logout } = useGitHubAuth(GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET);
    const { openRepo, refreshRepos } = useRepoList();
    const sftpAccounts = useSftpAccounts();
    const [sftpLoaded, setSftpLoaded] = useState(false);
    const [menuVisible, setMenuVisible] = useState(false);
    const [logoutDialogVisible, setLogoutDialogVisible] = useState(false);

    useEffect(() => {
        loadSftpAccounts().finally(() => setSftpLoaded(true));
    }, []);

    const sites = useMemo(() => {
        // Stable alphabetical order by the name shown on the card; recency only changes the highlight.
        const label = (site: string) =>
            (config.repoConfigs[site]?.siteUrl?.trim().replace(/^https?:\/\//i, '') || site.split('/')[1] || site).toLowerCase();
        return Object.keys(config.repoConfigs || {}).sort((a, b) => label(a).localeCompare(label(b)));
    }, [config.repoConfigs]);

    const entries = useMemo(() => {
        const repoLabel = (site: string) =>
            (config.repoConfigs[site]?.siteUrl?.trim().replace(/^https?:\/\//i, '') || site.split('/')[1] || site).toLowerCase();
        const list: ({ kind: 'repo'; site: string; label: string } | { kind: 'sftp'; account: SftpAccount; label: string })[] = [
            ...(token ? sites.map(site => ({ kind: 'repo' as const, site, label: repoLabel(site) })) : []),
            ...sftpAccounts.map(account => ({ kind: 'sftp' as const, account, label: (account.label || account.host).toLowerCase() })),
        ];
        return list.sort((a, b) => a.label.localeCompare(b.label));
    }, [sites, config.repoConfigs, token, sftpAccounts]);

    const heroTarget = useMemo(() => {
        if (config.lastOpened?.kind === 'sftp' && sftpAccounts.some(a => a.id === config.lastOpened?.id)) {
            return config.lastOpened;
        }
        if (config.lastOpened?.kind === 'repo' && token && config.repoConfigs[config.lastOpened.id]) {
            return config.lastOpened;
        }
        const mostRecentSftp = [...sftpAccounts]
            .filter(a => !!a.lastOpenedAt)
            .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0];
        if (!token || !config.repo) {
            return mostRecentSftp ? { kind: 'sftp' as const, id: mostRecentSftp.id } : null;
        }
        return { kind: 'repo' as const, id: config.repo };
    }, [config.lastOpened, config.repo, config.repoConfigs, sftpAccounts, token]);

    const booting = isConfigLoading || isAuthLoading || !sftpLoaded;
    // The site chooser is always the home screen, however many sites there are.
    useFocusEffect(useCallback(() => {
        if (!booting) ExpoSplashScreen.hideAsync();
    }, [booting]));

    // GitHub sign-in started from the chooser's top bar: report failures as a toast.
    useEffect(() => {
        if (error && !token) showToast(error, 'error');
    }, [error, token, showToast]);

    // Repo metadata (descriptions, privacy) for the cards; cached, refreshed quietly.
    useEffect(() => {
        if (token) refreshRepos();
    }, [token, refreshRepos]);

    if (booting) {
        return <View style={[styles.container, { backgroundColor: theme.colors.background }]} />;
    }

    if (!token && sftpAccounts.length === 0) {
        return (
            <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
                <View style={styles.centerContent}>
                    <View style={[styles.logoBadge, { backgroundColor: theme.colors.primaryContainer }]}>
                        <Image
                            source={require('../assets/images/android-icon-monochrome.png')}
                            style={[styles.logoImage, { tintColor: theme.colors.onPrimaryContainer }]}
                            resizeMode="contain"
                            accessibilityLabel="Flux logo"
                        />
                    </View>
                    <Text variant="displaySmall" style={styles.title}>Flux</Text>
                    <Text variant="bodyLarge" style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>
                        Write and publish to your GitHub site or pubnix server.
                    </Text>
                    <Button
                        mode="contained"
                        icon="github"
                        onPress={() => login()}
                        style={styles.loginButton}
                        contentStyle={styles.loginButtonContent}
                        labelStyle={{ fontSize: 16 }}
                    >
                        Connect GitHub
                    </Button>
                    <Button
                        mode="contained-tonal"
                        icon="server-plus"
                        onPress={() => router.push('/sftp-setup')}
                        style={styles.sftpButton}
                        contentStyle={styles.loginButtonContent}
                        labelStyle={{ fontSize: 15 }}
                    >
                        Add SFTP / Pubnix Server
                    </Button>
                    {error && (
                        <View style={[styles.errorBox, { backgroundColor: theme.colors.errorContainer }]}>
                            <Text style={{ color: theme.colors.onErrorContainer, textAlign: 'center' }}>{error}</Text>
                        </View>
                    )}
                </View>
            </View>
        );
    }

    const repoMeta = (fullName: string) => cachedRepos?.find(r => r.full_name === fullName);

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                large
                title="Flux"
                actions={[
                    ...(token
                        ? [{ icon: 'plus', label: 'Add a site', onPress: () => router.push('/add-repo') }]
                        : [
                            { icon: 'github', label: 'Connect GitHub', onPress: () => login() },
                            { icon: 'server-plus', label: 'Add SFTP server', onPress: () => router.push('/sftp-setup') },
                        ]),
                ]}
                right={!token ? undefined :
                    <Menu
                        visible={menuVisible}
                        onDismiss={() => setMenuVisible(false)}
                        anchor={<IconButton icon="dots-vertical" mode="contained-tonal" size={22} accessibilityLabel="More" onPress={() => setMenuVisible(true)} />}
                    >
                        <Menu.Item leadingIcon="server-plus" title="Add SFTP server" onPress={() => { setMenuVisible(false); router.push('/sftp-setup'); }} />
                        <Menu.Item leadingIcon="logout" title="Log out" onPress={() => { setMenuVisible(false); setLogoutDialogVisible(true); }} />
                    </Menu>
                }
            />

            <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}>
                {entries.length > 0 && (
                    <Animated.View entering={FadeIn.duration(300)} style={styles.sectionHead}>
                        <Text variant="labelLarge" style={{ color: theme.colors.primary, fontWeight: '700', letterSpacing: 0.4 }}>YOUR SITES</Text>
                    </Animated.View>
                )}
                {entries.map((entry, i) => (
                    entry.kind === 'repo' ? (
                        <SiteCard
                            key={entry.site}
                            site={entry.site}
                            index={i}
                            hero={heroTarget?.kind === 'repo' && heroTarget.id === entry.site}
                            description={repoMeta(entry.site)?.description}
                            onOpen={() => openRepo(entry.site)}
                            onLongPress={() => router.push(`/advanced-files?repo=${entry.site}`)}
                        />
                    ) : (
                        <SftpSiteCard
                            key={entry.account.id}
                            account={entry.account}
                            index={i}
                            hero={heroTarget?.kind === 'sftp' && heroTarget.id === entry.account.id}
                            onOpen={() => {
                                updateConfig({ lastOpened: { kind: 'sftp', id: entry.account.id } });
                                router.push(`/sftp?id=${encodeURIComponent(entry.account.id)}`);
                            }}
                            onLongPress={() => router.push(`/sftp-setup?id=${encodeURIComponent(entry.account.id)}`)}
                        />
                    )
                ))}


                {token && entries.length === 0 && (
                    <Animated.View entering={FadeInDown.springify().damping(18)} style={styles.emptyState}>
                        <Text variant="headlineSmall" style={{ fontWeight: '700', textAlign: 'center', marginBottom: 8 }}>No sites yet</Text>
                        <Text variant="bodyLarge" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginBottom: 24 }}>
                            Pick a GitHub repository or add an SFTP / pubnix server.
                        </Text>
                        <Button mode="contained" icon="plus" onPress={() => router.push('/add-repo')} contentStyle={{ height: 52 }} style={{ borderRadius: Shape.full }}>
                            Add a site
                        </Button>
                    </Animated.View>
                )}
            </ScrollView>

            <Portal>
                <ConfirmDialog
                    visible={logoutDialogVisible}
                    title="Log out?"
                    message="You'll need to connect GitHub again to edit your sites."
                    confirmLabel="Log out"
                    onDismiss={() => setLogoutDialogVisible(false)}
                    onConfirm={() => { setLogoutDialogVisible(false); logout(); }}
                />
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
    title: { marginTop: 24, fontWeight: '700', textAlign: 'center' },
    logoBadge: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    logoImage: { width: 112, height: 112 },
    subtitle: { textAlign: 'center', marginTop: 12, lineHeight: 24 },
    loginButton: { marginTop: 48, width: '100%', borderRadius: Shape.full },
    sftpButton: { marginTop: 12, width: '100%', borderRadius: Shape.full },
    loginButtonContent: { height: 56 },
    errorBox: { marginTop: 16, padding: 12, borderRadius: Shape.medium },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, paddingTop: 24, paddingBottom: 16 },
    list: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16, gap: 12 },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 4 },
    siteCard: { borderRadius: Shape.extraLarge, overflow: 'hidden' },
    heroCard: { borderRadius: Shape.extraLargeIncreased },
    siteInner: { alignItems: 'center', paddingVertical: 24, paddingHorizontal: 20, gap: 6 },
    statsPill: { borderRadius: Shape.full, paddingHorizontal: 12, paddingVertical: 5, marginTop: 8 },
    continuePill: { borderRadius: Shape.full, paddingHorizontal: 20, paddingVertical: 10, marginTop: 14 },
    emptyState: { paddingTop: 48, paddingHorizontal: 16, alignItems: 'center' },
});
