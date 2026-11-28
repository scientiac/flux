import { MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import { Buffer } from 'buffer';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAppNavigation } from '../hooks/use-app-navigation';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { Dialog, HelperText, IconButton, Portal, SegmentedButtons, Surface, Switch, Text, useTheme } from 'react-native-paper';
import TopBar from '../components/TopBar';
import ConfirmDialog, { Em } from '../components/ConfirmDialog';
import Field from '../components/Field';
import { useAppContext } from '../context/AppContext';

export default function Config() {
    const { config, updateRepoConfig, removeRepoConfig, showToast } = useAppContext();
    const theme = useTheme();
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
    }, [repoPath, contentDir, useStaticFolder, staticDir, assetsDir, postTemplate, siteUrl, showAdvancedFiles, syncSettingsToGitHub, sortBy, updateRepoConfig, from, router, openDashboard]);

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
    }, [repoPath, removeRepoConfig, showToast, backToSites]);

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title="Site settings"
                subtitle={repoPath || undefined}
                onBack={handleBack}
                actions={[
                    ...(currentRepoConfig ? [{ icon: 'delete-outline', label: 'Remove site', tone: 'danger' as const, onPress: () => setRemoveDialogVisible(true) }] : []),
                    { icon: 'check', label: 'Save settings', text: 'Save', tone: 'filled' as const, onPress: validateAndSave, disabled: isValidating || !contentDir, loading: isValidating },
                ]}
            />

            <ScrollView contentContainerStyle={styles.content}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 8 }}>
                    <Text variant="bodyMedium" style={[styles.subtitle, { color: theme.colors.outline, marginBottom: 0 }]}>
                        Settings for <Text style={{ fontWeight: 'bold', color: theme.colors.onBackground }}>{repoPath}</Text>
                    </Text>
                    {syncSettingsToGitHub && (
                        <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: theme.colors.primaryContainer, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <MaterialCommunityIcons name="sync" size={14} color={theme.colors.onPrimaryContainer} />
                            <Text variant="labelSmall" style={{ color: theme.colors.onPrimaryContainer, fontWeight: 'bold', lineHeight: 14 }}>GitHub Sync Active</Text>
                        </View>
                    )}
                </View>

                <Surface elevation={1} style={{ padding: 16, borderRadius: 20, backgroundColor: theme.colors.surfaceVariant, marginBottom: 24 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <View style={{ flex: 1, paddingRight: 16 }}>
                            <Text variant="titleMedium" style={{ color: theme.colors.primary, fontWeight: '700' }}>Cloud Settings Sync</Text>
                            <Text variant="bodySmall" style={{ color: theme.colors.outline, marginTop: 4 }}>
                                Automatically save and load site settings from a <Text style={{ fontStyle: 'italic' }}>flux.json</Text> file in your GitHub repository root. Disabling this will keep settings local to this device.
                            </Text>
                        </View>
                        <Switch value={syncSettingsToGitHub} onValueChange={setSyncSettingsToGitHub} />
                    </View>
                </Surface>

                <View style={styles.inputGroup}>
                    <Field
                        surface="screen"
                        label="Site URL"
                        value={siteUrl}
                        onChangeText={setSiteUrl}
                        mode="flat"
                        placeholder="e.g. https://example.com"
                        keyboardType="url"
                        autoCapitalize="none"
                        style={[styles.capsuleInput, { backgroundColor: theme.colors.surfaceVariant }]}
                        selectionColor={theme.colors.primary}
                        activeUnderlineColor={theme.colors.primary}
                        left={<Field.Icon icon="web" />}
                    />
                    <HelperText type="info">Your site's public URL. Used for quick access from the dashboard.</HelperText>
                </View>

                <View style={styles.inputGroup}>
                    <Field
                        surface="screen"
                        label="Posts Directory"
                        value={contentDir}
                        onChangeText={setContentDir}
                        mode="flat"
                        placeholder="e.g. content/posts"
                        style={[styles.capsuleInput, { backgroundColor: theme.colors.surfaceVariant }]}
                        selectionColor={theme.colors.primary}
                        activeUnderlineColor={theme.colors.primary}
                        left={<Field.Icon icon="folder-outline" />}
                    />
                    <HelperText type="info">Where your markdown files are stored.</HelperText>
                </View>

                <View style={[styles.inputGroup, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }]}>
                    <View style={{ flex: 1, paddingRight: 16 }}>
                        <Text variant="titleMedium" style={{ color: theme.colors.onBackground, fontWeight: '600' }}>Use Static Directory</Text>
                        <Text variant="bodySmall" style={{ color: theme.colors.outline, marginTop: 4 }}>
                            Separate content and assets using a framework-like static directory (e.g., Next.js, Zola). Disable for flat Markdown folders (e.g., Obsidian).
                        </Text>
                    </View>
                    <Switch value={useStaticFolder} onValueChange={setUseStaticFolder} />
                </View>

                {useStaticFolder && (
                    <View style={styles.inputGroup}>
                        <Field
                        surface="screen"
                            label="Static Directory"
                            value={staticDir}
                            onChangeText={setStaticDir}
                            mode="flat"
                            placeholder="e.g. static"
                            style={[styles.capsuleInput, { backgroundColor: theme.colors.surfaceVariant }]}
                            selectionColor={theme.colors.primary}
                            activeUnderlineColor={theme.colors.primary}
                            left={<Field.Icon icon="folder-home-outline" />}
                        />
                        <HelperText type="info">The root directory for static files (e.g. 'static' for Zola).</HelperText>
                    </View>
                )}

                <View style={styles.inputGroup}>
                    <Field
                        surface="screen"
                        label={useStaticFolder ? "Assets Directory (relative to Static)" : "Assets Directory (relative to root)"}
                        value={assetsDir}
                        onChangeText={setAssetsDir}
                        mode="flat"
                        placeholder="e.g. assets"
                        style={[styles.capsuleInput, { backgroundColor: theme.colors.surfaceVariant }]}
                        selectionColor={theme.colors.primary}
                        activeUnderlineColor={theme.colors.primary}
                        left={<Field.Icon icon="image-outline" />}
                    />
                    <HelperText type="info">Where images will be placed. Markdown links will use this path.</HelperText>
                </View>

                <View style={styles.inputGroup}>
                    <Field
                        surface="screen"
                        label="Post Frontmatter Template"
                        value={postTemplate}
                        onChangeText={setPostTemplate}
                        multiline
                        placeholder={'---\ntitle: {{title}}\n---'}
                        textAlignVertical="top"
                        style={{ minHeight: 168 }}
                        contentStyle={{ fontFamily: 'monospace', fontSize: 14, lineHeight: 20, paddingTop: 16 }}
                        selectionColor={theme.colors.primary}
                    />
                    <HelperText type="info">Defines the frontmatter for new posts. Use {'{{title}}'}, {'{{date}}'} and {'{{time}}'} as placeholders.</HelperText>
                </View>

                <View style={[styles.inputGroup, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }]}>
                    <View style={{ flex: 1, paddingRight: 16 }}>
                        <Text variant="titleMedium" style={{ color: theme.colors.onBackground, fontWeight: '600' }}>Show All Files</Text>
                        <Text variant="bodySmall" style={{ color: theme.colors.outline, marginTop: 4 }}>
                            Show non-markdown and hidden files (e.g. config, scripts, .gitignore) in the Posts tab.
                        </Text>
                    </View>
                    <Switch value={showAdvancedFiles} onValueChange={setShowAdvancedFiles} />
                </View>

                <View style={styles.inputGroup}>
                    <Text variant="titleMedium" style={{ color: theme.colors.onBackground, fontWeight: '600', marginBottom: 8 }}>Sort Order</Text>
                    <SegmentedButtons
                        value={sortBy}
                        onValueChange={(val: any) => setSortBy(val)}
                        buttons={[
                            { value: 'alphabetical', label: 'Alphabetical', icon: 'sort-alphabetical-ascending' },
                            { value: 'recency', label: 'Recency', icon: 'clock-outline' },
                        ]}
                    />
                    <HelperText type="info">Choose how your posts and drafts are ordered in the dashboard.</HelperText>
                </View>

                <Surface elevation={0} style={{ padding: 16, borderRadius: 20, backgroundColor: theme.colors.primaryContainer + '1A', marginTop: 12, borderStyle: 'dashed', borderWidth: 1, borderColor: theme.colors.primary }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <IconButton icon="information-outline" iconColor={theme.colors.primary} size={24} />
                        <View style={{ flex: 1 }}>
                            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, lineHeight: 18 }}>
                                Long-press the <Text style={{ fontWeight: 'bold' }}>Settings</Text> icon on the dashboard to enter <Text style={{ fontWeight: 'bold' }}>Advanced Mode</Text> for full repository file management. Long-press the <Text style={{ fontWeight: 'bold' }}>Globe</Text> icon to visit the GitHub repository.
                                {"\n\n"}
                                <Text>Long-press any repository in the repo listing to open it directly in File Management mode, even if it's not setup as a site.</Text>
                            </Text>
                        </View>
                    </View>
                </Surface>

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
    content: { padding: 24, paddingBottom: 48 },
    subtitle: { marginBottom: 24 },
    inputGroup: { marginBottom: 16 },
    capsuleInput: {
        backgroundColor: 'rgba(0,0,0,0.03)',
    },
});

