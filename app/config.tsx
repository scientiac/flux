import { MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import { Buffer } from 'buffer';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAppNavigation } from '../hooks/use-app-navigation';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { Portal, Switch, Text, useTheme } from 'react-native-paper';
import TopBar from '../components/TopBar';
import TabSwitcher from '../components/TabSwitcher';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Shape, Space } from '../constants/theme';
import ConfirmDialog from '../components/ConfirmDialog';
import Field from '../components/Field';
import { useAppContext } from '../context/AppContext';

/** A titled group: small accent heading + outlined card, same border as the post cards. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
    const theme = useTheme();
    return (
        <View style={styles.section}>
            <Text variant="labelLarge" style={{ color: theme.colors.primary, fontWeight: '700', letterSpacing: 0.4, marginLeft: 4, marginBottom: 8 }}>
                {title.toUpperCase()}
            </Text>
            <View style={[styles.card, { borderColor: theme.colors.outlineVariant }]}>{children}</View>
        </View>
    );
}

/** Toggle row: icon in a tonal circle, title + one-line description, switch. */
function SwitchRow({ icon, title, description, value, onValueChange }: { icon: string; title: string; description: string; value: boolean; onValueChange: (v: boolean) => void }) {
    const theme = useTheme();
    return (
        <View style={styles.switchRow}>
            <View style={[styles.iconBubble, { backgroundColor: theme.colors.secondaryContainer }]}>
                <MaterialCommunityIcons name={icon as any} size={20} color={theme.colors.onSecondaryContainer} />
            </View>
            <View style={{ flex: 1 }}>
                <Text variant="titleSmall" style={{ fontWeight: '700', color: theme.colors.onSurface }}>{title}</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2, lineHeight: 17 }}>{description}</Text>
            </View>
            <Switch value={value} onValueChange={onValueChange} />
        </View>
    );
}

function Hint({ children }: { children: React.ReactNode }) {
    const theme = useTheme();
    return <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 6, marginLeft: 4 }}>{children}</Text>;
}

export default function Config() {
    const { config, updateRepoConfig, removeRepoConfig, showToast } = useAppContext();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const { from } = useLocalSearchParams();
    const { openDashboard, backToSites } = useAppNavigation();

    const repoPath = config.repo;
    const currentRepoConfig = repoPath ? config.repoConfigs[repoPath] : null;

    const [contentDir, setContentDir] = useState(currentRepoConfig?.contentDir || 'content/posts');
    const [useStaticFolder, setUseStaticFolder] = useState(currentRepoConfig?.useStaticFolder ?? true);
    const [staticDir, setStaticDir] = useState(currentRepoConfig?.staticDir || 'static');
    const [assetsDir, setAssetsDir] = useState(currentRepoConfig?.assetsDir || 'assets');
    const [postTemplate, setPostTemplate] = useState(currentRepoConfig?.postTemplate || "+++\ntitle: {{title}}\ndate: {{date}}\ntime: {{time}}\n+++\n\n");
    const [siteUrl, setSiteUrl] = useState(currentRepoConfig?.siteUrl || '');
    const [description, setDescription] = useState(currentRepoConfig?.description || '');
    const [showAdvancedFiles, setShowAdvancedFiles] = useState(currentRepoConfig?.showAdvancedFiles ?? false);
    const [syncSettingsToGitHub, setSyncSettingsToGitHub] = useState(currentRepoConfig?.syncSettingsToGitHub ?? true);
    const [sortBy, setSortBy] = useState<'alphabetical' | 'recency'>(currentRepoConfig?.sortBy || 'alphabetical');
    const [isValidating, setIsValidating] = useState(false);

    // RESET FORM IMMEDIATELY ON CONFIG CHANGE
    useEffect(() => {
        if (currentRepoConfig) {
            setContentDir(currentRepoConfig.contentDir || 'content/posts');
            setUseStaticFolder(currentRepoConfig.useStaticFolder ?? true);
            setStaticDir(currentRepoConfig.staticDir || 'static');
            setAssetsDir(currentRepoConfig.assetsDir || 'assets');
            setPostTemplate(currentRepoConfig.postTemplate || "+++\ntitle: {{title}}\ndate: {{date}}\ntime: {{time}}\n+++\n\n");
            setSiteUrl(currentRepoConfig.siteUrl || '');
            setDescription(currentRepoConfig.description || '');
            setShowAdvancedFiles(currentRepoConfig.showAdvancedFiles ?? false);
            setSyncSettingsToGitHub(currentRepoConfig.syncSettingsToGitHub ?? true);
            setSortBy(currentRepoConfig.sortBy || 'alphabetical');
        } else {
            // Default values for new repo
            setContentDir('content/posts');
            setUseStaticFolder(true);
            setStaticDir('static');
            setAssetsDir('assets');
            setPostTemplate("---\ntitle: {{title}}\ndate: {{date}}\ndraft: true\n---\n\n");
            setSiteUrl('');
            setDescription('');
            setShowAdvancedFiles(false);
            setSyncSettingsToGitHub(true);
        }
    }, [currentRepoConfig]);

    // Remove confirmation dialog
    const [removeDialogVisible, setRemoveDialogVisible] = useState(false);

    const validateAndSave = useCallback(async () => {
        if (!repoPath) return;

        // Sanitize: strip trailing slashes
        const cleanContentDir = contentDir.replace(/^\/+|\/+$/g, '');
        const cleanStaticDir = staticDir.replace(/^\/+|\/+$/g, '');
        const cleanAssetsDir = assetsDir.replace(/^\/+|\/+$/g, '');

        const updatedRepoConfig = {
            contentDir: cleanContentDir,
            useStaticFolder,
            staticDir: cleanStaticDir,
            assetsDir: cleanAssetsDir,
            postTemplate: postTemplate,
            siteUrl: siteUrl.trim(),
            description: description.trim() || undefined,
            showAdvancedFiles,
            syncSettingsToGitHub,
            sortBy
        };

        // 1. Save locally and navigate IMMEDIATELY
        updateRepoConfig(repoPath, updatedRepoConfig);
        showToast('Settings saved', 'success');

        // Editing from the dashboard: go back to it. New site: go forward into its dashboard,
        // leaving [sites, dashboard] so back from there returns to the sites list.
        if (from === 'dashboard' && router.canGoBack()) router.back();
        else openDashboard();

        // 2. Perform heavy validation and sync in the background
        (async () => {
            try {
                const token = await SecureStore.getItemAsync('github_access_token');
                if (!token) return;

                // Ensure folders exist or create them
                const dirs = [cleanContentDir];
                if (useStaticFolder && cleanStaticDir && cleanAssetsDir) {
                    dirs.push(`${cleanStaticDir}/${cleanAssetsDir}`.replace(/\/+/g, '/'));
                } else if (useStaticFolder && cleanStaticDir) {
                    dirs.push(cleanStaticDir);
                } else if (cleanAssetsDir) {
                    dirs.push(cleanAssetsDir);
                }

                for (const dir of dirs) {
                    try {
                        await axios.get(`https://api.github.com/repos/${repoPath}/contents/${dir}`, {
                            headers: { Authorization: `token ${token}` }
                        });
                    } catch (e: any) {
                        if (e.response?.status === 404) {
                            await axios.put(`https://api.github.com/repos/${repoPath}/contents/${dir}/.gitkeep`, {
                                message: `add!(setup): initialized ${dir}`,
                                content: 'Ym9vdHN0cmFw',
                            }, {
                                headers: { Authorization: `token ${token}` }
                            });
                        }
                    }
                }

                if (syncSettingsToGitHub) {
                    let sha = undefined;
                    try {
                        const check = await axios.get(`https://api.github.com/repos/${repoPath}/contents/flux.json`, {
                            headers: { Authorization: `token ${token}` }
                        });
                        sha = check.data.sha;
                    } catch (e: any) {
                        if (e.response?.status !== 404) throw e;
                    }

                    await axios.put(`https://api.github.com/repos/${repoPath}/contents/flux.json`, {
                        message: 'fix!(config): updated Flux site settings',
                        content: Buffer.from(JSON.stringify(updatedRepoConfig, null, 2)).toString('base64'),
                        sha
                    }, {
                        headers: { Authorization: `token ${token}` }
                    });
                }
            } catch (e: any) {
                console.error('[Config] Background sync failed', e.message);
                showToast('GitHub sync background task failed', 'error');
            }
        })();
    }, [repoPath, contentDir, useStaticFolder, staticDir, assetsDir, postTemplate, siteUrl, description, showAdvancedFiles, syncSettingsToGitHub, sortBy, updateRepoConfig, from, router, openDashboard]);

    // Pop (with the proper back animation) instead of replacing the screen.
    const handleBack = useCallback(() => {
        if (router.canGoBack()) router.back();
        else router.replace(currentRepoConfig ? '/files' : '/');
        return true;
    }, [currentRepoConfig, router]);

    useEffect(() => {
        const backHandler = BackHandler.addEventListener('hardwareBackPress', handleBack);
        return () => backHandler.remove();
    }, [handleBack]);

    const handleRemoveSite = useCallback(async () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        if (!repoPath) return;
        setRemoveDialogVisible(false);

        // Try to delete flux.json from GitHub if sync was enabled
        if (syncSettingsToGitHub) {
            try {
                const token = await SecureStore.getItemAsync('github_access_token');
                const check = await axios.get(`https://api.github.com/repos/${repoPath}/contents/flux.json`, {
                    headers: { Authorization: `token ${token}` }
                });
                await axios.delete(`https://api.github.com/repos/${repoPath}/contents/flux.json`, {
                    headers: { Authorization: `token ${token}` },
                    data: {
                        message: 'fix!(config): removed Flux site settings',
                        sha: check.data.sha
                    }
                });
            } catch (e: any) {
                console.log('[Config] flux.json deletion failed or already missing', e.message);
            }
        }

        await removeRepoConfig(repoPath);
        showToast('Site removed from Flux', 'success');
        backToSites();
    }, [repoPath, removeRepoConfig, showToast, backToSites, syncSettingsToGitHub]);

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title="Site settings"
                onBack={handleBack}
                actions={[
                    ...(currentRepoConfig ? [{ icon: 'delete-outline', label: 'Remove site', tone: 'danger' as const, onPress: () => setRemoveDialogVisible(true) }] : []),
                    { icon: 'content-save-outline', label: 'Save settings', text: 'Save', tone: 'filled' as const, onPress: validateAndSave, disabled: isValidating || !contentDir, loading: isValidating },
                ]}
            />

            <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 48 + insets.bottom }]} keyboardShouldPersistTaps="handled">
                <View style={styles.chips}>
                    <View style={[styles.chip, { backgroundColor: theme.colors.secondaryContainer }]}>
                        <MaterialCommunityIcons name="source-repository" size={14} color={theme.colors.onSecondaryContainer} />
                        <Text variant="labelMedium" style={{ color: theme.colors.onSecondaryContainer, fontWeight: '700' }}>{repoPath}</Text>
                    </View>
                    {syncSettingsToGitHub && (
                        <View style={[styles.chip, { backgroundColor: theme.colors.primaryContainer }]}>
                            <MaterialCommunityIcons name="cloud-check-outline" size={14} color={theme.colors.onPrimaryContainer} />
                            <Text variant="labelMedium" style={{ color: theme.colors.onPrimaryContainer, fontWeight: '700' }}>Synced with GitHub</Text>
                        </View>
                    )}
                </View>

                <Section title="Sync">
                    <SwitchRow
                        icon="cloud-sync-outline"
                        title="Sync settings to GitHub"
                        description="Keep these settings in flux.json at the repo root, so other devices pick them up."
                        value={syncSettingsToGitHub}
                        onValueChange={setSyncSettingsToGitHub}
                    />
                </Section>

                <Section title="Site">
                    <View>
                        <Field
                            surface="screen"
                            label="Site URL"
                            value={siteUrl}
                            onChangeText={setSiteUrl}
                            placeholder="https://example.com"
                            keyboardType="url"
                            autoCapitalize="none"
                            left={<Field.Icon icon="web" />}
                        />
                        <Hint>Shown on the site list and opened from the dashboard.</Hint>
                    </View>
                    <View>
                        <Field
                            surface="screen"
                            label="Description (optional)"
                            value={description}
                            onChangeText={setDescription}
                            placeholder="My sister's art blog"
                            maxLength={80}
                            left={<Field.Icon icon="text-short" />}
                        />
                        <Hint>Your own line under the site&apos;s name on the site list. Empty shows the repository.</Hint>
                    </View>
                </Section>

                <Section title="Content">
                    <View>
                        <Field
                            surface="screen"
                            label="Posts directory"
                            value={contentDir}
                            onChangeText={setContentDir}
                            placeholder="content/posts"
                            autoCapitalize="none"
                            left={<Field.Icon icon="folder-outline" />}
                        />
                        <Hint>Where your markdown posts live.</Hint>
                    </View>
                    <SwitchRow
                        icon="folder-home-outline"
                        title="Use a static directory"
                        description="For Zola/Hugo-style sites with a separate static folder. Turn off for flat folders (e.g. Obsidian)."
                        value={useStaticFolder}
                        onValueChange={setUseStaticFolder}
                    />
                    {useStaticFolder && (
                        <View>
                            <Field
                                surface="screen"
                                label="Static directory"
                                value={staticDir}
                                onChangeText={setStaticDir}
                                placeholder="static"
                                autoCapitalize="none"
                                left={<Field.Icon icon="folder-home-outline" />}
                            />
                            <Hint>Root folder for static files.</Hint>
                        </View>
                    )}
                    <View>
                        <Field
                            surface="screen"
                            label={useStaticFolder ? 'Assets directory (inside static)' : 'Assets directory'}
                            value={assetsDir}
                            onChangeText={setAssetsDir}
                            placeholder="assets"
                            autoCapitalize="none"
                            left={<Field.Icon icon="image-outline" />}
                        />
                        <Hint>Uploaded images go here; markdown links use this path.</Hint>
                    </View>
                </Section>

                <Section title="New posts">
                    <View>
                        <Field
                            surface="screen"
                            label="Front matter template"
                            value={postTemplate}
                            onChangeText={setPostTemplate}
                            multiline
                            placeholder={'---\ntitle: {{title}}\n---'}
                            textAlignVertical="top"
                            style={{ minHeight: 168 }}
                            contentStyle={{ fontFamily: 'monospace', fontSize: 14, lineHeight: 20, paddingTop: 16 }}
                            selectionColor={theme.colors.primary}
                        />
                        <Hint>Placeholders: {'{{title}}'}, {'{{date}}'}, {'{{time}}'}.</Hint>
                    </View>
                </Section>

                <Section title="Dashboard">
                    <SwitchRow
                        icon="file-eye-outline"
                        title="Show all files"
                        description="Include non-markdown and hidden files in the Posts tab."
                        value={showAdvancedFiles}
                        onValueChange={setShowAdvancedFiles}
                    />
                    <View>
                        <Text variant="titleSmall" style={{ fontWeight: '700', color: theme.colors.onSurface, marginBottom: 10 }}>Sort posts and drafts</Text>
                        <TabSwitcher
                            value={sortBy}
                            onChange={(val: string) => setSortBy(val as any)}
                            buttons={[
                                { value: 'alphabetical', label: 'A–Z', icon: 'sort-alphabetical-ascending' },
                                { value: 'recency', label: 'Recent', icon: 'clock-outline' },
                            ]}
                        />
                    </View>
                </Section>

                <View style={[styles.tip, { backgroundColor: theme.colors.tertiaryContainer }]}>
                    <MaterialCommunityIcons name="lightbulb-on-outline" size={22} color={theme.colors.onTertiaryContainer} />
                    <Text variant="bodySmall" style={{ flex: 1, color: theme.colors.onTertiaryContainer, lineHeight: 19 }}>
                        <Text style={{ fontWeight: '700', color: theme.colors.onTertiaryContainer }}>Tips: </Text>
                        hold the settings button on the dashboard to manage every file in the repo; hold the globe button to open the repo on GitHub; hold a site on the site list to browse its files directly.
                    </Text>
                </View>
            </ScrollView>

            <Portal>
                <ConfirmDialog
                    visible={removeDialogVisible}
                    destructive
                    title="Remove site?"
                    message="Removes it from Flux with its cache and drafts. Nothing is deleted on GitHub."
                    confirmLabel="Remove"
                    onDismiss={() => setRemoveDialogVisible(false)}
                    onConfirm={handleRemoveSite}
                />
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { paddingHorizontal: Space.edge, paddingTop: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: Shape.full, paddingHorizontal: 12, paddingVertical: 6 },
    section: { marginBottom: 20 },
    card: { borderWidth: 1, borderRadius: Shape.large, padding: 16, gap: 18 },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    iconBubble: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
    tip: { flexDirection: 'row', gap: 12, borderRadius: Shape.large, padding: 16, alignItems: 'flex-start' },
});

