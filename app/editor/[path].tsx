import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Dimensions, Keyboard, Linking, Text as RNText, TextInput as NativeTextInput, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { default as Markdown } from 'react-native-markdown-display';
import { Button, Dialog, Text as PaperText, Portal, SegmentedButtons, useTheme } from 'react-native-paper';
import TopBar from '../../components/TopBar';
import RemoteImage from '../../components/RemoteImage';
import { needsAuthDownload, previewable } from '../../lib/image-cache';
import ConfirmDialog, { Em } from '../../components/ConfirmDialog';
import Field from '../../components/Field';
import TabSwitcher from '../../components/TabSwitcher';
import { FlashList } from '@shopify/flash-list';
import AssetCard from '../../components/AssetCard';
import ItemMenu, { type ItemMenuHandle, type MenuEntry } from '../../components/ItemMenu';
import { AssetGridSkeleton, EditorSkeleton } from '../../components/Skeleton';
import { classifyFile, isEditable, looksBinary, notEditableMessage } from '../../lib/file-types';
import Animated, { useAnimatedKeyboard, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppContext } from '../../context/AppContext';
import { clearAutosave, getAutosave, setAutosave } from '../../lib/autosave';
import { blobUrl, encodePath, getToken, rawHeaders } from '../../lib/github';
import { listDir, loadContent, moveFile, peekContent, putFile, putText, refresh, removeFile, useRepo } from '../../lib/repo-store';
import FloatingToolbar from '../../components/expressive/FloatingToolbar';
import SlidingTabContainer from '../../components/SlidingTabContainer';
import {
    peekCachedFileMeta as sftpPeekFileMeta,
    readFileWithMeta as sftpReadFileWithMeta,
    statFile as sftpStatFile,
    trustHostKey as sftpTrustHostKey,
    writeFile as sftpWriteFile,
} from '../../src/sftp/client';
import { applySyntaxSnippet, QuickInsertBar } from '../../src/sftp/components/QuickInsertBar';
import { MONO_LINE_HEIGHT, MONO_TEXT_STYLE } from '../../src/sftp/fonts';
import { parentRemotePath } from '../../src/sftp/path';
import { GemtextPreview, MonospacePreview } from '../../src/sftp/preview';
import { redactSecrets as sftpRedactSecrets } from '../../src/sftp/redact';
import { HostKeyMismatchDialog, HostKeyTrustDialog } from '../../src/sftp/screens/HostKeyDialogs';
import { getSftpAccount, loadSftpAccounts } from '../../src/sftp/store';
import { HostKeyMismatchError, HostKeyUntrustedError, type HostFingerprint } from '../../src/sftp/types';

const { width } = Dimensions.get('window');
const COLUMN_COUNT = 2;
const ASSET_SPACING = 12;
const ASSET_CONTAINER_PADDING = 16;
const ASSET_ITEM_WIDTH = (width - (ASSET_CONTAINER_PADDING * 2) - ASSET_SPACING) / COLUMN_COUNT;



const editorTabs = [
    { value: 'edit', label: 'Edit', icon: 'pencil' },
    { value: 'preview', label: 'Preview', icon: 'eye' },
    { value: 'assets', label: 'Assets', icon: 'image-multiple' },
];

const formatBytes = (bytes: number, decimals = 2) => {
    if (!bytes || bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
};

// Sub-component for Image Naming Dialog
const ImageNameDialog = ({ visible, onDismiss, onConfirm, initialValue, extension, size }: { visible: boolean, onDismiss: () => void, onConfirm: (val: string) => void, initialValue: string, extension: string, size?: number }) => {
    const [localValue, setLocalValue] = useState(initialValue);

    useEffect(() => {
        if (visible) {
            setLocalValue(initialValue);
        }
    }, [visible, initialValue]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss}>
            <Dialog.Title>New Asset</Dialog.Title>
            <Dialog.Content>
                <Field
                    label="Filename"
                    value={localValue}
                    onChangeText={setLocalValue}
                    mode="flat"
                    autoFocus
                    right={extension ? <Field.Affix text={'.' + extension} /> : null}
                />
                {size ? (
                    <PaperText variant="bodySmall" style={{ marginTop: 8, opacity: 0.6, textAlign: 'right' }}>
                        File size: {formatBytes(size)}
                    </PaperText>
                ) : null}
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button onPress={() => onConfirm(localValue)}>Add to Post</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Sub-component for Link/Mention Dialog
const LinkMentionDialog = ({ visible, onDismiss, onConfirm }: { visible: boolean, onDismiss: () => void, onConfirm: (url: string, text: string, type: string) => void }) => {
    const [url, setUrl] = useState('');
    const [text, setText] = useState('');
    const [type, setType] = useState('mention');

    useEffect(() => {
        if (visible) {
            const checkClipboard = async () => {
                try {
                    const hasString = await Clipboard.hasStringAsync();
                    if (hasString) {
                        const content = await Clipboard.getStringAsync();
                        if (content.match(/^https?:\/\//i)) {
                            setUrl(content);
                        } else {
                            setUrl('');
                        }
                    } else {
                        setUrl('');
                    }
                } catch (e) {
                    console.error('Clipboard check failed', e);
                    setUrl('');
                }
                setText('');
                setType('mention');
            };
            checkClipboard();
        }
    }, [visible]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>Add Link / Mention</Dialog.Title>
            <Dialog.Content>
                <SegmentedButtons
                    value={type}
                    onValueChange={setType}
                    buttons={[
                        { value: 'mention', label: 'Mention', icon: 'link' },
                        { value: 'like', label: 'Like', icon: 'heart-outline' },
                        { value: 'reply', label: 'Reply', icon: 'reply' },
                    ]}
                    style={{ marginBottom: 16 }}
                />
                <Field
                    label="URL"
                    value={url}
                    onChangeText={setUrl}
                    mode="outlined"
                    style={{ marginBottom: 12 }}
                    autoCapitalize="none"
                    keyboardType="url"
                />
                <Field
                    label="Display Text"
                    value={text}
                    onChangeText={setText}
                    mode="outlined"
                    placeholder="Optional for mentions"
                />
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button mode="contained" onPress={() => onConfirm(url, text, type)} disabled={!url} style={{ borderRadius: 20 }}>Insert</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Sub-component for Asset Type Selection
const AssetTypeDialog = ({ visible, onDismiss, onSelect }: { visible: boolean, onDismiss: () => void, onSelect: (type: 'image' | 'video' | 'file') => void }) => {
    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>New Asset</Dialog.Title>
            <Dialog.Content>
                <PaperText variant="bodyMedium" style={{ marginBottom: 16 }}>Choose the type of asset you want to upload:</PaperText>
                <View style={{ gap: 8 }}>
                    <Button mode="outlined" icon="image" onPress={() => onSelect('image')} style={{ borderRadius: 12 }}>Image</Button>
                    <Button mode="outlined" icon="video" onPress={() => onSelect('video')} style={{ borderRadius: 12 }}>Video</Button>
                    <Button mode="outlined" icon="file" onPress={() => onSelect('file')} style={{ borderRadius: 12 }}>Other</Button>
                </View>
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Sub-component for Commit Message Dialog
const CommitDialog = ({ visible, onDismiss, onPublish, initialMsg, isDraft, initialFilename }: { visible: boolean, onDismiss: () => void, onPublish: (msg: string) => void, initialMsg: string, isDraft: boolean, initialFilename: string }) => {
    const [localMsg, setLocalMsg] = useState(initialMsg);
    const theme = useTheme();

    useEffect(() => {
        if (visible) {
            setLocalMsg(initialMsg);
        }
    }, [visible, initialMsg]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>Publish to GitHub</Dialog.Title>
            <Dialog.Content>
                <Field
                    label="Commit Message"
                    value={localMsg}
                    onChangeText={setLocalMsg}
                    mode="flat"
                    style={{ marginBottom: 8 }}
                />
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button mode="contained" onPress={() => onPublish(localMsg)} style={{ borderRadius: 20 }}>Push</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Stabilize image rendering in Markdown preview
const MemoizedMarkdownImage = React.memo(({ uri, headers, alt, theme, name }: any) => {
    const [aspectRatio, setAspectRatio] = useState<number | null>(null);
    const [gaveUp, setGaveUp] = useState(false);
    // Auth headers only ever go to GitHub's API, never to external image hosts.
    const source = { uri, headers: needsAuthDownload(uri) ? headers : undefined };
    if (gaveUp || previewable(name || uri) === 'no') return null;

    return (
        <View style={{ marginVertical: 16, alignItems: 'center', width: '100%' }}>
            <RemoteImage
                source={source}
                name={name}
                style={{ width: '100%', borderRadius: 16 }}
                aspectRatio={aspectRatio || 16 / 9}
                contentFit="contain"
                onAspect={setAspectRatio}
                onGiveUp={() => setGaveUp(true)}
            />
            {alt ? (
                <PaperText style={{ color: theme.colors.onSurfaceVariant, fontSize: 13, marginTop: 8, fontStyle: 'italic' }}>
                    {alt}
                </PaperText>
            ) : null}
        </View>
    );
}, (prev, next) => {
    return prev.uri === next.uri &&
        prev.name === next.name &&
        prev.alt === next.alt &&
        prev.theme.colors.surfaceVariant === next.theme.colors.surfaceVariant &&
        JSON.stringify(prev.headers) === JSON.stringify(next.headers);
});



// Sub-component for Assets Manager
const AssetsManager = ({ repoPath, staticDir, assetsDir, onInsert }: { repoPath: string | null, staticDir: string, assetsDir: string, onInsert: (item: any) => void }) => {
    const { config } = useAppContext();
    const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
    const [renameVisible, setRenameVisible] = useState(false);
    const [selectedAsset, setSelectedAsset] = useState<any>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [githubToken, setGithubToken] = useState<string | null>(null);
    const theme = useTheme();

    const repoConfig = repoPath ? config.repoConfigs[repoPath] : null;
    const snap = useRepo(repoPath);
    const fullPath = [
        repoConfig && repoConfig.useStaticFolder !== false ? staticDir.replace(/^\/+|\/+$/g, '') : '',
        assetsDir.replace(/^\/+|\/+$/g, ''),
    ].filter(Boolean).join('/');
    // Straight from the local tree: no network round trip to show the grid.
    const assets = useMemo(() => (snap ? listDir(snap, fullPath).filter(i => !i._isDir) : []), [snap, fullPath]);
    const isLoading = !!snap && !snap.hasData;
    const assetMenuRef = useRef<ItemMenuHandle<any>>(null);
    const assetMenuEntries = useCallback((): MenuEntry[] => [
        { key: 'rename', title: 'Rename', icon: 'cursor-text' },
        { key: 'delete', title: 'Delete', icon: 'delete-outline', destructive: true },
    ], []);

    useEffect(() => {
        getToken().then(setGithubToken);
    }, []);

    const fetchAssets = useCallback(async () => {
        if (!repoPath) return;
        setIsRefreshing(true);
        try {
            await refresh(repoPath, { force: true });
        } finally {
            setIsRefreshing(false);
        }
    }, [repoPath]);

    const handleDelete = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        if (selectedAsset && repoPath) {
            removeFile(repoPath, selectedAsset.path, `fix!(assets): deleted ${selectedAsset.name}`);
        }
        setDeleteConfirmVisible(false);
        setSelectedAsset(null);
    };

    const handleRename = useCallback((newName: string) => {
        if (!selectedAsset || !newName || !repoPath) return;
        const ext = selectedAsset.name.split('.').pop();
        const cleanName = newName.includes('.') ? newName : `${newName}.${ext}`;
        const parentDir = selectedAsset.path.includes('/') ? selectedAsset.path.substring(0, selectedAsset.path.lastIndexOf('/')) : '';
        const newPath = parentDir ? `${parentDir}/${cleanName}`.replace(/\/+/g, '/') : cleanName;
        if (newPath !== selectedAsset.path) {
            moveFile(repoPath, selectedAsset.path, newPath, `fix!(assets): renamed ${selectedAsset.name} to ${cleanName}`);
        }
        setRenameVisible(false);
        setSelectedAsset(null);
    }, [selectedAsset, repoPath]);

    if (isLoading && assets.length === 0) {
        return (
            <ScrollView contentContainerStyle={styles.assetsGrid}>
                <AssetGridSkeleton />
            </ScrollView>
        );
    }

    if (assets.length === 0) {
        return (
            <View style={styles.center}>
                <PaperText style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}>
                    {`No assets found in ${[staticDir, assetsDir].filter(Boolean).join('/') || 'root'}`}
                </PaperText>
                <Button mode="text" onPress={() => fetchAssets()} icon="refresh">Refresh</Button>
            </View>
        );
    }

    const headers = rawHeaders(githubToken);

    return (
        <View style={{ flex: 1 }}>
            <FlashList
                masonry
                numColumns={2}
                data={assets}
                keyExtractor={(item) => item.path}
                contentContainerStyle={{ paddingHorizontal: 11, paddingTop: 0, paddingBottom: 100 }}
                refreshControl={
                    <RefreshControl
                        refreshing={isRefreshing}
                        onRefresh={() => fetchAssets()}
                        colors={[theme.colors.primary]}
                        progressBackgroundColor={theme.colors.surface}
                    />
                }
                ListHeaderComponent={
                    <PaperText variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant, marginHorizontal: 6, marginBottom: 4 }}>
                        Tap to insert into the post
                    </PaperText>
                }
                renderItem={({ item }) => (
                    <AssetCard
                        name={item.name}
                        cacheKey={item.sha}
                        source={item.download_url ? { uri: item.download_url, headers: item.download_url.startsWith('https://api.github.com') ? headers : undefined } : undefined}
                        size={item.size}
                        pending={item.isPending}
                        onPress={() => { Haptics.selectionAsync(); onInsert(item); }}
                        onMenu={(e) => {
                            Haptics.selectionAsync();
                            assetMenuRef.current?.open({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }, item);
                        }}
                    />
                )}
                ListEmptyComponent={
                    isLoading ? (
                        <AssetGridSkeleton />
                    ) : (
                        <View style={styles.emptyState}>
                            <PaperText style={{ opacity: 0.5 }}>No assets found</PaperText>
                        </View>
                    )
                }
            />

            < Portal >
                <ItemMenu
                    ref={assetMenuRef}
                    entriesFor={assetMenuEntries}
                    titleFor={(item: any) => item?.name}
                    onSelect={(key: string, item: any) => {
                        setSelectedAsset(item);
                        if (key === 'rename') setRenameVisible(true);
                        else setDeleteConfirmVisible(true);
                    }}
                />
                <Dialog visible={renameVisible} onDismiss={() => setRenameVisible(false)}>
                    <Dialog.Title>Rename Asset</Dialog.Title>
                    <Dialog.Content>
                        <Field
                            label="New Name"
                            defaultValue={selectedAsset?.name.split('.')[0]}
                            onSubmitEditing={(e) => handleRename(e.nativeEvent.text)}
                            mode="outlined"
                            autoFocus
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setRenameVisible(false)}>Cancel</Button>
                    </Dialog.Actions>
                </Dialog>

                <ConfirmDialog
                    visible={deleteConfirmVisible}
                    destructive
                    title="Delete asset?"
                    message={<PaperText variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}><Em>{selectedAsset?.name}</Em> will be deleted. Posts using it will show a broken image.</PaperText>}
                    confirmLabel="Delete"
                    onDismiss={() => setDeleteConfirmVisible(false)}
                    onConfirm={handleDelete}
                />
            </Portal >
        </View >
    );
};


export default function Editor() {
    const { path, new: isNewParam, title: titleParam, repo: repoParam, sftp: sftpParam } = useLocalSearchParams();
    const isNew = isNewParam === 'true';
    const decodedPath = decodeURIComponent(path as string);
    const sftpAccountId = typeof sftpParam === 'string' && sftpParam ? sftpParam : null;
    const isSftp = !!sftpAccountId;
    const isLocalDraft = !isSftp && decodedPath.startsWith('draft_');
    const fileName = decodedPath.split('/').pop() || decodedPath;
    // Drafts are always markdown. Gemtext (.gmi) gets Edit/Preview + monospace toggle.
    const fileKind = isLocalDraft ? 'markdown' : classifyFile(decodedPath);
    const isMarkdown = fileKind === 'markdown';
    const isGemtext = fileKind === 'gemtext';
    const formatConflictTime = (ms?: number) => {
        if (!ms) return 'Unknown time';
        return new Date(ms).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });
    };

    const hasPreview = isMarkdown || isGemtext || isSftp;
    const showAssetsTab = isMarkdown && !isSftp;
    const activeTabs = useMemo(
        () => (showAssetsTab ? editorTabs : editorTabs.slice(0, 2)),
        [showAssetsTab]
    );
    const draftId = isLocalDraft ? decodedPath.replace('draft_', '') : null;

    const { config, localDrafts, saveDraft, deleteDraft, showToast } = useAppContext();
    const theme = useTheme();
    const router = useRouter();

    const repoPath = isSftp ? null : ((repoParam as string) || config.repo);
    const repoConfig = repoPath ? config.repoConfigs[repoPath] : null;

    const autosaveKey = isSftp ? `sftp:${sftpAccountId}::${decodedPath}` : `${repoPath}::${decodedPath}`;
    const draft = isLocalDraft ? localDrafts.find(d => d.id === draftId) : undefined;
    const [useMonospace, setUseMonospace] = useState(() => !isMarkdown);
    const useMonoPipeline = useMonospace && (isSftp || isGemtext);
    const [monoCharW, setMonoCharW] = useState(8.4);
    const [sftpSaving, setSftpSaving] = useState(false);
    const [sftpTrustProbe, setSftpTrustProbe] = useState<Omit<HostFingerprint, 'pinnedAt'> | null>(null);
    const [sftpMismatch, setSftpMismatch] = useState<HostKeyMismatchError | null>(null);
    const [sftpPendingAction, setSftpPendingAction] = useState<'load' | 'save' | null>(null);
    const [sftpConflict, setSftpConflict] = useState<{
        isExistingNewFile: boolean;
        localModifiedAt?: number;
        remoteModifiedAt: number;
    } | null>(null);

    // Everything needed for the first frame comes from local caches, synchronously.
    const [initial] = useState(() => {
        if (isSftp) {
            const autosaved = getAutosave(autosaveKey);
            if (isNew) {
                const heading = isGemtext && titleParam ? `# ${titleParam}\n\n` : '';
                return { content: autosaved ?? heading, title: undefined, loaded: true, remote: { content: heading, modifiedAt: 0 } };
            }
            const cached = sftpAccountId ? sftpPeekFileMeta(sftpAccountId, decodedPath) : null;
            return {
                content: autosaved ?? cached?.content ?? '',
                title: undefined,
                loaded: autosaved !== null || cached !== null,
                remote: cached !== null ? { content: cached.content, modifiedAt: cached.modifiedAt } : undefined,
            };
        }
        if (isLocalDraft) return { content: draft?.content ?? '', title: draft?.title, loaded: true, remote: undefined as { content: string; sha?: string; modifiedAt?: number } | undefined };
        const autosaved = getAutosave(autosaveKey);
        if (isNew) {
            let template = repoConfig?.postTemplate || "---\ntitle: {{title}}\ndate: {{date}}\ndraft: true\n---\n\n";
            const now = new Date();
            template = template.replace(/{{title}}/g, (titleParam as string) || '')
                .replace(/{{date}}/g, now.toISOString().split('T')[0])
                .replace(/{{time}}/g, now.toLocaleTimeString('en-GB', { hour12: false }));
            return { content: autosaved ?? template, title: undefined, loaded: true, remote: { content: template } };
        }
        const cached = repoPath ? peekContent(repoPath, decodedPath) : null;
        return {
            content: autosaved ?? cached?.content ?? '',
            title: undefined,
            loaded: autosaved !== null || cached !== null,
            remote: cached ? { content: cached.content, sha: cached.sha } : undefined,
        };
    });

    const [content, setContent] = useState(initial.content);
    const [title, setTitle] = useState(initial.title || (titleParam as string) || decodedPath.split('/').pop()?.replace('.md', '') || '');
    const [isLoading, setIsLoading] = useState(!initial.loaded);
    const showSyntaxBar = (isSftp || isGemtext) && !isLoading;
    const [selection, setSelection] = useState({ start: 0, end: 0 });
    const [viewportWidth, setViewportWidth] = useState(width);
    // The remote version this editor is based on; edits are "unsaved" relative to it.
    const remoteRef = useRef<{ content: string; sha?: string; modifiedAt?: number }>(initial.remote ?? { content: '' });
    const initialDraftRef = useRef(draft);
    const contentRef = useRef(content);
    useEffect(() => {
        contentRef.current = content;
    }, [content]);

    // Mode: 'edit' | 'preview' | 'assets'
    const [mode, setMode] = useState('edit');
    const editorSelectedIndex = ['edit', 'preview', 'assets'].indexOf(mode);
    const tabIndex = useSharedValue(0);

    // Snapshot content for preview to avoid re-renders on every keystroke
    const [previewContent, setPreviewContent] = useState('');

    // Asset Staging
    // const [pendingAssets, setPendingAssets] = useState<{ [filename: string]: string }>({}); // Removed pending, we upload immediately
    const [lastPickedUri, setLastPickedUri] = useState<string | null>(null);
    const [pickedFilename, setPickedFilename] = useState('');
    const [pickedAssetExtension, setPickedAssetExtension] = useState('');
    const [pickedAssetSize, setPickedAssetSize] = useState<number | undefined>();
    const [pickedAssetType, setPickedAssetType] = useState<'image' | 'video' | 'file'>('image');
    const [isAssetTypeVisible, setIsAssetTypeVisible] = useState(false);
    const [isImageNameVisible, setIsImageNameVisible] = useState(false);

    // Commit UI states
    const [isCommitModalVisible, setIsCommitModalVisible] = useState(false);
    const [isLinkModalVisible, setIsLinkModalVisible] = useState(false);

    const [githubToken, setGithubToken] = useState<string | null>(null);
    const snap = useRepo(repoPath);
    // The app draws edge-to-edge: tell Reanimated the bars are translucent, otherwise it toggles the
    // window's system-bar fitting on mount/unmount and the whole screen jerks down and back up.
    const keyboard = useAnimatedKeyboard({ isStatusBarTranslucentAndroid: true, isNavigationBarTranslucentAndroid: true });
    const insets = useSafeAreaInsets();
    // Keep the editor above the keyboard (edge-to-edge: the window itself never resizes).
    const keyboardPadding = useAnimatedStyle(() => ({ paddingBottom: Math.max(keyboard.height.value, insets.bottom) }));

    const inputRef = useRef<React.ComponentRef<typeof NativeTextInput>>(null);

    // Keyboard dismissed (back button/gesture): drop focus like a notes app does, so the
    // next tap is a fresh focus that places the cursor exactly where you touch.
    useEffect(() => {
        const sub = Keyboard.addListener('keyboardDidHide', () => inputRef.current?.blur());
        return () => sub.remove();
    }, []);

    // Keep the cursor above the keyboard. Android decides whether the cursor is visible when the
    // input gains focus, i.e. before the keyboard has opened and shrunk the viewport, so a tap near
    // the bottom of a long post ends up under the keyboard. Once the keyboard is up, measure where
    // the cursor is (an invisible Text with the same width/font, holding the text before the cursor)
    // and scroll just enough to put it a couple of lines above the keyboard.
    const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
    const scrollY = useRef(0);
    const viewportH = useRef(0);
    const selectionRef = useRef(selection);
    useEffect(() => {
        selectionRef.current = selection;
    }, [selection]);
    const [caretProbe, setCaretProbe] = useState<string | null>(null);
    useEffect(() => {
        const sub = Keyboard.addListener('keyboardDidShow', () => {
            setCaretProbe(contentRef.current.slice(0, selectionRef.current.end));
        });
        return () => sub.remove();
    }, []);
    const onCaretMeasured = useCallback((textHeight: number) => {
        setCaretProbe(null);
        const LINE = useMonoPipeline ? MONO_LINE_HEIGHT : 28;
        const topPad = useMonoPipeline ? 16 : 24;
        const caretBottom = topPad + textHeight; // paddingTop + text above (and including) the cursor line
        const top = scrollY.current;
        const bottom = top + viewportH.current;
        if (caretBottom + LINE * 2 > bottom) {
            scrollRef.current?.scrollTo({ y: caretBottom + LINE * 2 - viewportH.current, animated: true });
        } else if (caretBottom - LINE < top) {
            scrollRef.current?.scrollTo({ y: Math.max(0, caretBottom - LINE * 3), animated: true });
        }
    }, [useMonoPipeline]);

    const longestLineLen = useMemo(() => {
        if (!useMonoPipeline) return 0;
        let max = 0;
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].length > max) max = lines[i].length;
        }
        return max;
    }, [content, useMonoPipeline]);

    const monoInputWidth = useMemo(() => {
        const minW = Math.max(240, viewportWidth - 24);
        if (!useMonoPipeline) return minW;
        return Math.max(minW, Math.ceil(longestLineLen * monoCharW + 48));
    }, [useMonoPipeline, viewportWidth, longestLineLen, monoCharW]);

    const handleQuickInsert = useCallback((kind: Parameters<typeof applySyntaxSnippet>[2]) => {
        const { nextContent, nextSelection } = applySyntaxSnippet(contentRef.current, selectionRef.current, kind);
        contentRef.current = nextContent;
        selectionRef.current = nextSelection;
        setContent(nextContent);
        setSelection(nextSelection);
        requestAnimationFrame(() => {
            inputRef.current?.focus();
            inputRef.current?.setNativeProps({ selection: nextSelection });
        });
    }, []);

    // Load Token for Image Rendering
    useEffect(() => {
        getToken().then(setGithubToken);
        // Ensure keyboard is dismissed when leaving editor
        return () => Keyboard.dismiss();
    }, []);

    const markdownStyle = useMemo(() => StyleSheet.create({
        body: {
            color: theme.colors.onSurface,
            fontSize: 16,
            lineHeight: 26,
            fontFamily: Platform.select({ ios: 'System', android: 'sans-serif' }),
        },
        heading1: {
            fontSize: 34,
            fontWeight: '900',
            color: theme.colors.primary,
            marginBottom: 20,
            marginTop: 30,
            lineHeight: 42,
            letterSpacing: -0.5,
        },
        heading2: {
            fontSize: 28,
            fontWeight: '800',
            color: theme.colors.primary,
            marginBottom: 16,
            marginTop: 24,
            lineHeight: 36,
            letterSpacing: -0.3,
        },
        heading3: {
            fontSize: 22,
            fontWeight: '700',
            color: theme.colors.primary,
            marginBottom: 12,
            marginTop: 20,
            lineHeight: 30,
        },
        link: {
            color: theme.colors.primary,
            textDecorationLine: 'underline',
            fontWeight: '600',
        },
        paragraph: {
            marginVertical: 8,
            lineHeight: 24,
        },
        blockquote: {
            borderColor: theme.colors.primary,
            borderLeftWidth: 6,
            marginLeft: 0,
            paddingLeft: 16,
            paddingVertical: 8,
            marginVertical: 12,
            backgroundColor: theme.colors.surfaceVariant + '40',
            color: theme.colors.onSurfaceVariant,
            fontStyle: 'italic',
            borderRadius: 4,
        },
        code_block: {
            fontFamily: Platform.select({ ios: 'Courier', default: 'monospace' }),
            backgroundColor: theme.dark ? 'rgba(255, 255, 255, 0.08)' : theme.colors.surfaceVariant,
            color: theme.colors.onSurfaceVariant,
            padding: 16,
            borderRadius: 12,
            fontSize: 14,
            marginVertical: 16,
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
        },
        fence: {
            fontFamily: Platform.select({ ios: 'Courier', default: 'monospace' }),
            backgroundColor: theme.dark ? 'rgba(255, 255, 255, 0.08)' : theme.colors.surfaceVariant,
            color: theme.colors.onSurfaceVariant,
            padding: 16,
            borderRadius: 12,
            fontSize: 14,
            marginVertical: 16,
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
        },
        code_inline: {
            fontFamily: Platform.select({ ios: 'Courier', default: 'monospace' }),
            backgroundColor: theme.dark ? 'rgba(255, 255, 255, 0.12)' : theme.colors.surfaceVariant,
            color: theme.colors.secondary,
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 6,
            fontSize: 14,
        },
        table: {
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
            borderRadius: 8,
            marginVertical: 16,
            overflow: 'hidden',
        },
        tr: {
            borderBottomWidth: 1,
            borderColor: theme.colors.outlineVariant,
            flexDirection: 'row',
        },
        th: {
            padding: 12,
            backgroundColor: theme.colors.surfaceVariant,
            fontWeight: 'bold',
            flex: 1,
        },
        td: {
            padding: 12,
            flex: 1,
        },
        strong: {
            fontWeight: 'bold',
            color: theme.colors.onSurface,
        },
        em: {
            fontStyle: 'italic',
        },
        hr: {
            backgroundColor: theme.colors.outlineVariant,
            height: 1,
            marginVertical: 24,
        },
        list_item: {
            marginVertical: 4,
        },
        handwriting: {
            fontFamily: Platform.select({ ios: 'Bradley Hand', android: 'cursive', default: 'cursive' }),
            fontSize: Platform.select({ ios: 18, default: 16 }),
            textDecorationLine: 'underline',
            fontWeight: '300',
            letterSpacing: 0.5,
        },
    }), [theme]);

    // Stabilize headers for image rendering to prevent refetches
    const imageHeaders = useMemo(() => rawHeaders(githubToken), [githubToken]);
    const entries = snap?.entries;

    // Custom Render Rules to fix Image "key" crash and handle Auth
    const renderRules = useMemo(() => {
        const hwState = { active: false };

        return {
            body: (node: any, children: any, parent: any, styles: any) => {
                hwState.active = false;
                return <View key={node.key} style={styles.body}>{children}</View>;
            },
            // Explicit heading rules — the library renders headings as View containers,
            // but View can't cascade text styles in RN, so we render as Text directly.
            heading1: (node: any, children: any, parent: any, styles: any) => (
                <RNText key={node.key} style={markdownStyle.heading1}>{children}</RNText>
            ),
            heading2: (node: any, children: any, parent: any, styles: any) => (
                <RNText key={node.key} style={markdownStyle.heading2}>{children}</RNText>
            ),
            heading3: (node: any, children: any, parent: any, styles: any) => (
                <RNText key={node.key} style={markdownStyle.heading3}>{children}</RNText>
            ),
            heading4: (node: any, children: any, parent: any, styles: any) => (
                <RNText key={node.key} style={[markdownStyle.heading3, { fontSize: 18 }]}>{children}</RNText>
            ),
            heading5: (node: any, children: any, parent: any, styles: any) => (
                <RNText key={node.key} style={[markdownStyle.heading3, { fontSize: 16 }]}>{children}</RNText>
            ),
            heading6: (node: any, children: any, parent: any, styles: any) => (
                <RNText key={node.key} style={[markdownStyle.heading3, { fontSize: 14 }]}>{children}</RNText>
            ),
            image: (node: any, children: any, parent: any, styles: any) => {
            const { src, alt } = node.attributes;
            let uri = src;

            if (repoPath && repoConfig && !src.startsWith('http')) {
                const cleanSrc = src.replace(/^\/+/, '');
                // If it's a relative path to assets, prepend staticDir
                const assetsPath = repoConfig.assetsDir.replace(/^\/+|\/+$/g, '');
                const staticPath = repoConfig.useStaticFolder !== false ? repoConfig.staticDir.replace(/^\/+|\/+$/g, '') : '';

                let targetPath = cleanSrc;
                if (!cleanSrc.includes('/')) {
                    // Simple filename, use configured paths
                    targetPath = [staticPath, assetsPath, cleanSrc].filter(Boolean).join('/');
                } else {
                    // It has a path. Check if it's already the full path or relative to assets
                    const parts = cleanSrc.split('/');
                    const firstPart = parts[0];
                    const assetsParts = assetsPath.split('/').filter(Boolean);
                    const firstAssetsPart = assetsParts[0];

                    if (firstAssetsPart && firstPart === firstAssetsPart) {
                        // Link is like /assets/img.png. Prepend staticDir if needed.
                        targetPath = [staticPath, cleanSrc].filter(Boolean).join('/');
                    }
                    // If it already starts with staticPath, it's a full path, keep it.
                }

                targetPath = targetPath.replace(/\/+/g, '/');
                // Prefer the local copy of a just-uploaded asset, then the content-addressed blob URL
                // (cached on disk forever), and fall back to the contents API.
                const entry = entries?.get(targetPath);
                uri = entry?.localUri
                    ?? (entry && !entry.sha.startsWith('pending-') ? blobUrl(repoPath, entry.sha) : `https://api.github.com/repos/${repoPath}/contents/${encodePath(targetPath)}`);
            }

            return (
                <MemoizedMarkdownImage
                    key={node.key}
                    uri={uri}
                    name={src}
                    headers={imageHeaders}
                    alt={alt}
                    theme={theme}
                />
            );
        },
        // Plain RN Text (not Paper's) so bold/italic/colour inherit from the parent
        // strong/em/heading Text instead of being reset to the theme's default weight.
        softbreak: (node: any, children: any, parent: any, styles: any, inheritedStyles: any = {}) => {
            return <RNText key={node.key} style={inheritedStyles}> </RNText>;
        },
        text: (node: any, children: any, parent: any, styles: any, inheritedStyles: any = {}) => {
            const content = node.content;

            // Split into parts to handle stateful handwriting and custom markers
            const parts = content.split(/(\[\[HW_[SE]\]\]|\[\[(?:LIKE|REPLY):.*?\]\])/g);

            return (
                <RNText key={node.key} style={[inheritedStyles, styles.text]}>
                    {parts.map((part: string, i: number) => {
                        if (part === '[[HW_S]]') {
                            hwState.active = true;
                            return null;
                        }
                        if (part === '[[HW_E]]') {
                            hwState.active = false;
                            return null;
                        }

                        const likeMatch = part.match(/^\[\[LIKE:(.*?)\|(.*?)\]\]$/);
                        if (likeMatch) {
                            const [url, label] = [likeMatch[1], likeMatch[2]];
                            return (
                                <RNText key={i} onPress={() => Linking.openURL(url)} style={hwState.active ? styles.handwriting : undefined}>
                                    <MaterialCommunityIcons name="heart" size={16} color={theme.colors.error} />
                                    <RNText style={styles.link}>{' '}{label}</RNText>
                                </RNText>
                            );
                        }

                        const replyMatch = part.match(/^\[\[REPLY:(.*?)\|(.*?)\]\]$/);
                        if (replyMatch) {
                            const [url, label] = [replyMatch[1], replyMatch[2]];
                            return (
                                <RNText key={i} onPress={() => Linking.openURL(url)} style={hwState.active ? styles.handwriting : undefined}>
                                    <MaterialCommunityIcons name="reply" size={16} color={theme.colors.primary} />
                                    <RNText style={styles.link}>{' '}{label}</RNText>
                                </RNText>
                            );
                        }

                        return <RNText key={i} style={hwState.active ? styles.handwriting : undefined}>{part}</RNText>;
                    })}
                </RNText>
            );
        },
        };
    }, [repoPath, repoConfig, imageHeaders, theme, entries, markdownStyle]);


    const leaveNotEditable = useCallback((message: string) => {
        showToast(message, 'info');
        if (router.canGoBack()) router.back();
    }, [showToast, router]);

    useEffect(() => {
        if (!isEditable(fileKind)) leaveNotEditable(notEditableMessage(fileKind, fileName));
        else if (!isLoading && looksBinary(contentRef.current)) leaveNotEditable(notEditableMessage('binary', fileName));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isLoading]);

    // SFTP initial load (and default monospace preference from the server config).
    const loadSftpBody = useCallback(async (forceRefresh = false) => {
        if (!isSftp || !sftpAccountId) return;
        try {
            await loadSftpAccounts();
            const acct = getSftpAccount(sftpAccountId);
            if (acct && acct.monospaceDefault !== undefined) {
                setUseMonospace(acct.monospaceDefault);
            }
            if (isNew && !forceRefresh) {
                setIsLoading(false);
                return;
            }
            const res = await sftpReadFileWithMeta(sftpAccountId, decodedPath);
            remoteRef.current = { content: res.content, modifiedAt: res.modifiedAt };
            const autosaved = forceRefresh ? null : getAutosave(autosaveKey);
            if (autosaved === null) {
                setContent(res.content);
                if (forceRefresh) {
                    clearAutosave(autosaveKey);
                    showToast('Reloaded from server', 'info');
                }
            }
        } catch (e) {
            if (e instanceof HostKeyUntrustedError) {
                setSftpPendingAction('load');
                setSftpTrustProbe(e.probe);
            } else if (e instanceof HostKeyMismatchError) {
                setSftpPendingAction('load');
                setSftpMismatch(e);
            } else {
                showToast(`Couldn't load file: ${sftpRedactSecrets(e)}`, 'error');
            }
        } finally {
            setIsLoading(false);
        }
    }, [isSftp, sftpAccountId, isNew, decodedPath, autosaveKey, showToast]);

    useEffect(() => {
        if (!isSftp) return;
        const timer = setTimeout(() => { loadSftpBody(); }, 0);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Content not cached yet: fetch it once (then it's cached for good). Also sync the tree.
    useEffect(() => {
        if (isSftp || isLocalDraft || isNew || !repoPath) return;
        refresh(repoPath, { contentDir: repoConfig?.contentDir });
        if (initial.loaded) return;
        loadContent(repoPath, decodedPath)
            .then(body => {
                remoteRef.current = body;
                setContent(body.content);
            })
            .catch(e => showToast(`Couldn't load post: ${e.message}`, 'error'))
            .finally(() => setIsLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // The post changed on GitHub: pick it up, unless the user has unsaved edits.
    const remoteSha = snap?.entries.get(decodedPath)?.sha;
    useEffect(() => {
        if (!repoPath || isLocalDraft || isNew || isLoading || !remoteSha || remoteSha.startsWith('pending-')) return;
        if (remoteSha === remoteRef.current.sha) return;
        const untouched = contentRef.current === remoteRef.current.content;
        loadContent(repoPath, decodedPath).then(body => {
            remoteRef.current = body;
            if (untouched && contentRef.current !== body.content) setContent(body.content);
        }).catch(() => { /* keep what we have */ });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [remoteSha, isLoading]);

    const draftDirPath = useCallback(() => {
        if (isLocalDraft) return draft?.dirPath;
        if (!repoConfig) return undefined;
        const contentDir = repoConfig.contentDir.replace(/\/+$/, '');
        if (!decodedPath.startsWith(contentDir + '/')) return undefined;
        const relativePath = decodedPath.substring(contentDir.length + 1);
        const lastSlash = relativePath.lastIndexOf('/');
        return lastSlash > -1 ? relativePath.substring(0, lastSlash) : '';
    }, [isLocalDraft, draft?.dirPath, repoConfig, decodedPath]);

    // A draft made from an existing post remembers that post, so publishing updates it in place.
    const sourcePath = isLocalDraft ? draft?.sourcePath : (isNew ? undefined : decodedPath);
    const persistDraft = useCallback((id: string, text: string) => {
        saveDraft({
            id,
            title: title || 'Untitled Draft',
            content: text,
            lastModified: new Date().toISOString(),
            repoPath: repoPath || '',
            dirPath: draftDirPath(),
            sourcePath,
        });
    }, [saveDraft, title, repoPath, draftDirPath, sourcePath]);

    /** Id for saving this post's edits as a draft: reuse the draft that already holds edits to it. */
    const draftIdForPost = () =>
        localDrafts.find(d => d.repoPath === repoPath && d.sourcePath && d.sourcePath === decodedPath)?.id ?? Date.now().toString();

    // Continuous local persistence: drafts save themselves, posts keep an autosave of unpublished edits.
    const persistedRef = useRef(initial.content);
    useEffect(() => {
        if (isLoading || content === persistedRef.current) return;
        const timer = setTimeout(() => {
            persistedRef.current = content;
            if (isLocalDraft && draftId) persistDraft(draftId, content);
            else if (content === remoteRef.current.content) clearAutosave(autosaveKey);
            else setAutosave(autosaveKey, content);
        }, 500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [content, title, isLoading]);

    const switchMode = useCallback((val: string) => {
        tabIndex.set(['edit', 'preview', 'assets'].indexOf(val));
        Haptics.selectionAsync();
        if (val !== 'edit') Keyboard.dismiss();
        startTransition(() => {
            if (val === 'preview') {
                if (isGemtext || isSftp) {
                    setPreviewContent(contentRef.current);
                } else {
                    // Strip frontmatter (YAML or TOML) for preview
                    let clean = contentRef.current.replace(/^---\s*[\s\S]*?\n---\s*\n?/, '').replace(/^\+\+\+\s*[\s\S]*?\n\+\+\+\s*\n?/, '');
                    // [_Text_] -> [[HW_S]]Text[[HW_E]] (markers keep nested markdown like links working)
                    clean = clean.replace(/\[_([\s\S]*?)_\]/g, '[[HW_S]]$1[[HW_E]]');
                    clean = clean.replace(/<a class="u-like-of" href="([^"]+)">(.*?)<\/a>/g, '[[LIKE:$1|$2]]');
                    clean = clean.replace(/<a class="u-in-reply-to" href="([^"]+)">(.*?)<\/a>/g, '[[REPLY:$1|$2]]');
                    setPreviewContent(clean);
                }
            }
            setMode(val);
        });
    }, [tabIndex, isGemtext, isSftp]);

    const handleSftpSave = useCallback(async (forceOverwrite = false) => {
        if (!isSftp || !sftpAccountId) return;
        Keyboard.dismiss();
        setSftpSaving(true);
        try {
            // Remote timestamp check before saving to prevent silently overwriting concurrent edits.
            if (!forceOverwrite) {
                const remoteStat = await sftpStatFile(sftpAccountId, decodedPath);
                if (!isNew && remoteStat.exists && remoteRef.current.modifiedAt && remoteStat.modifiedAt > 0 && remoteStat.modifiedAt !== remoteRef.current.modifiedAt) {
                    setSftpConflict({
                        isExistingNewFile: false,
                        localModifiedAt: remoteRef.current.modifiedAt,
                        remoteModifiedAt: remoteStat.modifiedAt,
                    });
                    return;
                }
                if (isNew && remoteStat.exists) {
                    setSftpConflict({
                        isExistingNewFile: true,
                        remoteModifiedAt: remoteStat.modifiedAt,
                    });
                    return;
                }
            }

            const body = contentRef.current;
            const res = await sftpWriteFile(sftpAccountId, decodedPath, body);
            remoteRef.current = { content: body, modifiedAt: res.modifiedAt || remoteRef.current.modifiedAt };
            clearAutosave(autosaveKey);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            showToast(res.atomic ? `Saved ${fileName}` : `Saved ${fileName} (non-atomic fallback)`, 'success');
            if (isNew) router.setParams({ new: '' });
        } catch (e) {
            if (e instanceof HostKeyUntrustedError) {
                setSftpPendingAction('save');
                setSftpTrustProbe(e.probe);
            } else if (e instanceof HostKeyMismatchError) {
                setSftpPendingAction('save');
                setSftpMismatch(e);
            } else {
                showToast(`Save failed: ${sftpRedactSecrets(e)}`, 'error');
            }
        } finally {
            setSftpSaving(false);
        }
    }, [isSftp, sftpAccountId, decodedPath, autosaveKey, fileName, isNew, router, showToast]);

    const handlePublish = async (msg: string) => {
        if (!repoPath || (isLocalDraft && !repoConfig)) return;
        Keyboard.dismiss();
        setIsCommitModalVisible(false);

        let cleanPostPath = decodedPath.replace(/^\/+/, '').replace(/\/+/g, '/');
        if (isLocalDraft && draft?.sourcePath) {
            // Edits to an existing post: publish back over that post.
            cleanPostPath = draft.sourcePath;
        } else if (isLocalDraft) {
            const normalized = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
            const dir = draft?.dirPath ? `${repoConfig!.contentDir}/${draft.dirPath}` : repoConfig!.contentDir;
            cleanPostPath = `${dir}/${normalized}.md`.replace(/^\/+/, '').replace(/\/+/g, '/');
        }
        const fileName = cleanPostPath.split('/').pop();
        const message = msg || (isNew ? `add!(content): created ${title}` : `fix!(content): updated ${title}`);

        // Optimistic: the post is in the list and the cache right now; GitHub catches up in the background.
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await putText(repoPath, cleanPostPath, content, message, `Published ${fileName}`);
        remoteRef.current = { content, sha: peekContent(repoPath, cleanPostPath)?.sha };
        clearAutosave(autosaveKey);
        clearAutosave(`${repoPath}::${cleanPostPath}`);
        showToast('Publishing…', 'info');

        if (isLocalDraft && draftId) deleteDraft(draftId);
        // Any other draft holding edits to this post is now superseded.
        localDrafts
            .filter(d => d.repoPath === repoPath && d.sourcePath === cleanPostPath && d.id !== draftId)
            .forEach(d => deleteDraft(d.id));
        // Same screen, new identity (draft/new post -> published post): update params, no transition.
        if (isLocalDraft || isNew) router.setParams({ path: encodeURIComponent(cleanPostPath), new: '' });
    };

    const handleSaveLocal = (shouldRedirect = true, silent = false) => {
        const id = draftId || draftIdForPost();
        persistDraft(id, content);
        if (!silent) showToast('Draft saved', 'success');
        if (!isLocalDraft && shouldRedirect) {
            // The edits now live in the draft.
            clearAutosave(autosaveKey);
            router.setParams({ path: `draft_${id}`, new: '' });
        }
    };

    const handlePickAsset = async (type: 'image' | 'video' | 'file') => {
        setIsAssetTypeVisible(false);
        setPickedAssetType(type);
        try {
            if (type === 'image' || type === 'video') {
                const result = await ImagePicker.launchImageLibraryAsync({
                    mediaTypes: type === 'image' ? ['images'] : ['videos'],
                    allowsEditing: type === 'image',
                    quality: 0.8,
                });

                if (!result.canceled && result.assets && result.assets.length > 0) {
                    const asset = result.assets[0];
                    let uri = asset.uri;
                    if (type === 'image') {
                        const resized = await ImageManipulator.manipulateAsync(
                            asset.uri,
                            [{ resize: { width: 1200 } }],
                            { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG }
                        );
                        uri = resized.uri;
                    }
                    setLastPickedUri(uri);
                    const originalName = asset.fileName || '';
                    const parts = originalName.split('.');
                    const ext = parts.pop() || '';
                    setPickedFilename('');
                    setPickedAssetExtension(ext);
                    setPickedAssetSize(asset.fileSize);
                    setIsImageNameVisible(true);
                }
            } else {
                const result = await DocumentPicker.getDocumentAsync({
                    type: '*/*',
                    copyToCacheDirectory: true,
                });

                if (!result.canceled && result.assets && result.assets.length > 0) {
                    const asset = result.assets[0];
                    setLastPickedUri(asset.uri);
                    const originalName = asset.name || '';
                    const parts = originalName.split('.');
                    const ext = parts.pop() || '';
                    setPickedFilename('');
                    setPickedAssetExtension(ext);
                    setPickedAssetSize(asset.size);
                    setIsImageNameVisible(true);
                }
            }
        } catch (e) {
            console.error('Pick failed', e);
            showToast('Failed to pick file', 'error');
        }
    };

    const confirmLink = (url: string, text: string, type: string) => {
        setIsLinkModalVisible(false);
        let linkStr = '';
        if (type === 'mention') {
            linkStr = `[${text || url}](${url})`;
        } else if (type === 'like') {
            linkStr = `<a class="u-like-of" href="${url}">${text || url}</a>`;
        } else if (type === 'reply') {
            linkStr = `<a class="u-in-reply-to" href="${url}">${text || url}</a>`;
        }

        const newContent = content.substring(0, selection.start) + linkStr + content.substring(selection.end);
        setContent(newContent);
        showToast('Link inserted', 'success');
    };

    const confirmAsset = (name: string) => {
        if (!lastPickedUri || !name || !repoConfig || !repoPath) return;
        setIsImageNameVisible(false);

        const finalName = name.endsWith(`.${pickedAssetExtension}`) ? name : `${name}.${pickedAssetExtension}`;
        const assetsPath = repoConfig.assetsDir.replace(/^\/+|\/+$/g, '');
        const staticPath = repoConfig.useStaticFolder !== false ? repoConfig.staticDir.replace(/^\/+|\/+$/g, '') : '';
        const relativePath = `/${[assetsPath, finalName].filter(Boolean).join('/')}`;
        const assetPath = [staticPath, assetsPath, finalName].filter(Boolean).join('/');
        const isImg = finalName.match(/\.(jpg|jpeg|png|gif|webp)$/i);
        const markdown = isImg ? `![${finalName}](${relativePath})` : `[${finalName}](${relativePath})`;

        try {
            // Shows up (and previews) immediately from the local file; uploads in the background.
            putFile(repoPath, assetPath, lastPickedUri, `add!(assets): uploaded ${finalName}`, `Uploaded ${finalName}`);
            setContent(content.substring(0, selection.start) + markdown + content.substring(selection.end));
            setLastPickedUri(null);
        } catch (e: any) {
            showToast(`Couldn't add file: ${e.message}`, 'error');
        }
    };

    const handleInsertAsset = (item: any) => {
        const filename = item.name;
        const isConfigured = !!repoConfig;
        const contentDirClean = repoConfig?.contentDir.replace(/^\/+|\/+$/g, '') || '';
        const isUnderContent = isConfigured && decodedPath.startsWith(contentDirClean) && contentDirClean !== '';

        let relativePath;
        if (isUnderContent && repoConfig) {
            const assetsPath = repoConfig.assetsDir.replace(/^\/+|\/+$/g, '');
            relativePath = `/${[assetsPath, filename].filter(Boolean).join('/')}`;
        } else {
            // Exact repo path for non-content files or unconfigured repos
            relativePath = `/${item.path}`;
        }

        const isImg = filename.match(/\.(jpg|jpeg|png|gif|webp)$/i);
        const markdown = isImg ? `![${filename}](${relativePath})` : `[${filename}](${relativePath})`;
        const newContent = content.substring(0, selection.start) + markdown + content.substring(selection.end);
        setContent(newContent);
        switchMode('edit');
    };

    // Navigate away. Saving/discarding is decided in the leave dialog before this runs.
    const handleBack = useCallback(async () => {
        Keyboard.dismiss();
        if (router.canGoBack()) {
            router.back();
        } else if (isSftp && sftpAccountId) {
            const parentDir = parentRemotePath(decodedPath);
            router.replace(`/sftp?id=${encodeURIComponent(sftpAccountId)}&dir=${encodeURIComponent(parentDir)}`);
        } else {
            // Fallback to files if we're at the root (prevents closing app)
            router.replace('/files');
        }
    }, [router, isSftp, sftpAccountId, decodedPath]);

    // Every way out of the editor (system back/gesture, the app bar arrow) asks first.
    const [leaveVisible, setLeaveVisible] = useState(false);
    const [leaveHasChanges, setLeaveHasChanges] = useState(false);
    const requestLeave = useCallback(() => {
        Keyboard.dismiss();
        Haptics.selectionAsync();
        const changed = isLoading
            ? false
            : isLocalDraft
                ? contentRef.current !== (initialDraftRef.current?.content ?? '') || title !== (initialDraftRef.current?.title ?? title)
                : contentRef.current !== remoteRef.current.content;
        setLeaveHasChanges(changed);
        setLeaveVisible(true);
    }, [isLocalDraft, isLoading, title]);

    /** Edits to a post go to Drafts; the post itself stays as published. */
    const leaveSavingDraft = () => {
        setLeaveVisible(false);
        const id = draftIdForPost();
        persistDraft(id, contentRef.current);
        clearAutosave(autosaveKey);
        showToast('Saved to drafts', 'success');
        handleBack();
    };

    /** Throw the changes away: nothing is kept on the device. */
    const leaveDiscarding = () => {
        setLeaveVisible(false);
        clearAutosave(autosaveKey);
        if (isLocalDraft && draftId) {
            if (isNew || !initialDraftRef.current) deleteDraft(draftId);
            else saveDraft(initialDraftRef.current);
        }
        handleBack();
    };

    const leaveKeepingDraft = () => {
        setLeaveVisible(false);
        handleSaveLocal(false, true);
        handleBack();
    };

    useEffect(() => {
        const onBackPress = () => {
            if (leaveVisible) setLeaveVisible(false); // back again closes the dialog
            else requestLeave();
            return true;
        };
        const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
        return () => subscription.remove();
    }, [leaveVisible, requestLeave]);

    const handleDiscard = async () => {
        Keyboard.dismiss();
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        clearAutosave(autosaveKey);
        if (isLocalDraft && draftId) {
            // New draft: drop it. Existing draft: restore it to how it was when opened.
            if (isNew || !initialDraftRef.current) deleteDraft(draftId);
            else saveDraft(initialDraftRef.current);
        }
        // Just go back without saving
        if (router.canGoBack()) {
            router.back();
        } else if (isSftp && sftpAccountId) {
            const parentDir = parentRemotePath(decodedPath);
            router.replace(`/sftp?id=${encodeURIComponent(sftpAccountId)}&dir=${encodeURIComponent(parentDir)}`);
        } else {
            router.replace('/files');
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title={isLocalDraft ? (title ? title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : 'untitled-draft') + '.md' : fileName}
                subtitle={isSftp ? (isNew ? 'New remote file' : isGemtext ? 'SFTP · Gemtext' : 'SFTP') : isLocalDraft ? 'Draft · saved on this device' : snap?.pending.has(decodedPath) ? 'Syncing…' : isNew ? 'New post' : isMarkdown ? 'Post' : isGemtext ? 'Gemtext' : 'Text file'}
                onBack={requestLeave}
                actions={[
                    ...((isLocalDraft || isNew) ? [{ icon: 'delete-outline', label: 'Discard', tone: 'danger' as const, onPress: handleDiscard }] : []),
                    ...(isGemtext || isSftp ? [{
                        icon: useMonospace ? 'format-font' : 'code-tags',
                        label: useMonospace ? 'Switch to proportional font' : 'Switch to monospace font',
                        onPress: () => { Haptics.selectionAsync(); setUseMonospace(v => !v); },
                    }] : []),
                    ...(isMarkdown && !isSftp ? [{
                        icon: isLocalDraft ? 'content-save-outline' : 'file-document-edit-outline',
                        label: isLocalDraft ? 'Save draft' : 'Save as draft',
                        onPress: () => handleSaveLocal(true),
                        disabled: isLoading,
                    }] : []),
                    isSftp
                        ? { icon: 'content-save-outline', label: 'Save to server', text: 'Save', tone: 'filled' as const, onPress: () => handleSftpSave(false), disabled: isLoading || sftpSaving, loading: sftpSaving }
                        : { icon: 'cloud-upload-outline', label: 'Publish', text: 'Publish', tone: 'filled' as const, onPress: () => setIsCommitModalVisible(true), disabled: isLoading },
                ]}
            />

            {hasPreview && (
                <View style={styles.tabContainer}>
                    <TabSwitcher
                        value={mode}
                        onChange={switchMode}
                        buttons={activeTabs}
                        style={{ marginHorizontal: 16 }}
                    />
                </View>
            )}

            <Animated.View style={[styles.editorContainer, keyboardPadding]}>
                <SlidingTabContainer index={tabIndex} selectedIndex={editorSelectedIndex}>
                    <View style={{ flex: 1 }}>
                        {isLoading ? (
                            <ScrollView>
                                <EditorSkeleton />
                            </ScrollView>
                        ) : (
                            // Non-scrolling input inside a ScrollView: taps place the cursor where you touch,
                            // and Android's ScrollView scrolls to keep the cursor visible while typing.
                            <ScrollView
                                ref={scrollRef}
                                style={{ flex: 1 }}
                                contentContainerStyle={{ flexGrow: 1 }}
                                keyboardShouldPersistTaps="handled"
                                scrollEventThrottle={16}
                                onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }}
                                onLayout={e => {
                                    viewportH.current = e.nativeEvent.layout.height;
                                    setViewportWidth(e.nativeEvent.layout.width);
                                }}
                            >
                            {useMonoPipeline ? (
                                <RNText
                                    style={[MONO_TEXT_STYLE, styles.monoMeasureProbe]}
                                    pointerEvents="none"
                                    onLayout={e => {
                                        const measured = e.nativeEvent.layout.width / 10;
                                        if (measured > 4 && Math.abs(measured - monoCharW) > 0.05) {
                                            setMonoCharW(measured);
                                        }
                                    }}
                                >
                                    MMMMMMMMMM
                                </RNText>
                            ) : null}
                            {useMonoPipeline ? (
                                // Exact Joon parity: JetBrains Mono inside horizontal ScrollView so ASCII art never wraps.
                                <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    keyboardShouldPersistTaps="handled"
                                    contentContainerStyle={{ minWidth: '100%', flexGrow: 1 }}
                                >
                                    <View style={{ width: monoInputWidth, flexGrow: 1 }}>
                                        {caretProbe !== null && (
                                            <RNText
                                                style={[styles.caretProbeMono, MONO_TEXT_STYLE, { color: 'transparent' }]}
                                                pointerEvents="none"
                                                onLayout={e => onCaretMeasured(e.nativeEvent.layout.height)}
                                            >
                                                {caretProbe + '\u200b'}
                                            </RNText>
                                        )}
                                        <NativeTextInput
                                            ref={inputRef}
                                            style={[
                                                styles.monoInput,
                                                MONO_TEXT_STYLE,
                                                { color: theme.colors.onSurface, backgroundColor: theme.colors.background },
                                            ]}
                                            multiline
                                            scrollEnabled={false}
                                            disableFullscreenUI
                                            autoCorrect={false}
                                            spellCheck={false}
                                            autoCapitalize="none"
                                            value={content}
                                            onChangeText={setContent}
                                            onSelectionChange={e => setSelection(e.nativeEvent.selection)}
                                            placeholder={isGemtext ? '# Hello Gemini\n\nWrite Gemtext here...' : 'Start typing...'}
                                            placeholderTextColor={theme.colors.onSurfaceVariant}
                                            selectionColor={theme.colors.primary}
                                            cursorColor={theme.colors.primary}
                                            textAlignVertical="top"
                                        />
                                    </View>
                                </ScrollView>
                            ) : (
                                <>
                                    {caretProbe !== null && (
                                        <RNText
                                            style={[styles.caretProbe, useMonospace && { fontFamily: 'monospace', fontSize: 15 }, { color: 'transparent' }]}
                                            pointerEvents="none"
                                            onLayout={e => onCaretMeasured(e.nativeEvent.layout.height)}
                                        >
                                            {/* Zero-width char so a trailing newline still counts as a line. */}
                                            {caretProbe + '\u200b'}
                                        </RNText>
                                    )}
                                    <NativeTextInput
                                        ref={inputRef}
                                        style={[styles.input, useMonospace && styles.codeInput, { color: theme.colors.onSurface, backgroundColor: theme.colors.background }]}
                                        multiline
                                        scrollEnabled={false}
                                        // Plain text/code/monospace: no autocorrect or capitalisation getting in the way.
                                        autoCorrect={!useMonospace}
                                        spellCheck={!useMonospace}
                                        autoCapitalize={useMonospace ? 'none' : 'sentences'}
                                        value={content}
                                        onChangeText={setContent}
                                        onSelectionChange={e => setSelection(e.nativeEvent.selection)}
                                        placeholder={isGemtext ? '# Hello Gemini\n\nWrite Gemtext here...' : isSftp ? 'Start typing...' : 'Write something beautiful...'}
                                        placeholderTextColor={theme.colors.onSurfaceVariant}
                                        selectionColor={theme.colors.primary}
                                        cursorColor={theme.colors.primary}
                                        textAlignVertical="top"
                                    />
                                </>
                            )}
                            </ScrollView>
                        )}
                        {/* Quick-insert syntax bar for Gemtext & monospace SFTP files */}
                        {showSyntaxBar && editorSelectedIndex === 0 && (
                            <QuickInsertBar onInsert={handleQuickInsert} />
                        )}
                        {/* M3 Expressive floating toolbar (native Compose on Android) */}
                        {showAssetsTab && editorSelectedIndex === 0 && !isLoading && (
                            <FloatingToolbar
                                style={styles.floatingToolbar}
                                actions={[
                                    { key: 'link', symbol: require('../../assets/symbols/add_link.xml'), fallbackIcon: 'link-plus', label: 'Insert link or mention', onPress: () => setIsLinkModalVisible(true) },
                                    { key: 'asset', symbol: require('../../assets/symbols/attach_file.xml'), fallbackIcon: 'file-plus-outline', label: 'Attach asset', onPress: () => setIsAssetTypeVisible(true) },
                                ]}
                            />
                        )}
                    </View>

                    {/* Preview Tab */}
                    <View style={{ flex: 1 }}>
                        <ScrollView style={styles.previewContainer} contentContainerStyle={{ paddingBottom: 100 }}>
                            {isGemtext ? (
                                <GemtextPreview content={previewContent} />
                            ) : isSftp ? (
                                <MonospacePreview content={previewContent} />
                            ) : (
                                <Markdown style={markdownStyle} rules={renderRules}>
                                    {previewContent}
                                </Markdown>
                            )}
                        </ScrollView>
                    </View>

                    {/* Assets Tab */}
                    <View style={{ flex: 1 }}>
                        {showAssetsTab ? (
                            <AssetsManager
                                repoPath={repoPath}
                                staticDir={repoConfig?.staticDir || ''}
                                assetsDir={repoConfig?.assetsDir || ''}
                                onInsert={handleInsertAsset}
                            />
                        ) : null}
                    </View>
                </SlidingTabContainer>
            </Animated.View>

            <Portal>
                <AssetTypeDialog
                    visible={isAssetTypeVisible}
                    onDismiss={() => setIsAssetTypeVisible(false)}
                    onSelect={handlePickAsset}
                />

                <LinkMentionDialog
                    visible={isLinkModalVisible}
                    onDismiss={() => setIsLinkModalVisible(false)}
                    onConfirm={confirmLink}
                />

                <ImageNameDialog
                    visible={isImageNameVisible}
                    onDismiss={() => setIsImageNameVisible(false)}
                    onConfirm={confirmAsset}
                    initialValue={pickedFilename}
                    extension={pickedAssetExtension}
                    size={pickedAssetSize}
                />

                <ConfirmDialog
                    visible={leaveVisible}
                    title={leaveHasChanges ? 'Unsaved changes' : 'Leave editor?'}
                    message={
                        !leaveHasChanges
                            ? (isLocalDraft ? 'Your draft is saved.' : 'Nothing to publish.')
                            : isLocalDraft
                                ? 'Keep these changes in the draft, or discard them?'
                                : isMarkdown
                                    ? 'Publish them, keep them as a draft, or discard them.'
                                    : 'Publish them or discard them.'
                    }
                    cancelLabel="Stay"
                    confirmLabel="Leave"
                    onDismiss={() => setLeaveVisible(false)}
                    onConfirm={() => { setLeaveVisible(false); handleBack(); }}
                    stackedActions={!leaveHasChanges ? undefined : isLocalDraft ? [
                        { label: 'Keep draft', icon: 'content-save-outline', tone: 'filled', onPress: leaveKeepingDraft },
                        { label: 'Discard changes', icon: 'delete-outline', tone: 'danger', onPress: leaveDiscarding },
                    ] : isSftp ? [
                        { label: 'Save to server', icon: 'content-save-outline', tone: 'filled', onPress: () => { setLeaveVisible(false); handleSftpSave(false); } },
                        { label: 'Discard changes', icon: 'delete-outline', tone: 'danger' as const, onPress: leaveDiscarding },
                    ] : [
                        { label: 'Publish', icon: 'cloud-upload-outline', tone: 'filled', onPress: () => { setLeaveVisible(false); setIsCommitModalVisible(true); } },
                        ...(isMarkdown ? [{ label: 'Save as draft', icon: 'file-document-edit-outline', tone: 'tonal' as const, onPress: leaveSavingDraft }] : []),
                        { label: 'Discard changes', icon: 'delete-outline', tone: 'danger' as const, onPress: leaveDiscarding },
                    ]}
                />

                <CommitDialog
                    visible={isCommitModalVisible}
                    onDismiss={() => setIsCommitModalVisible(false)}
                    onPublish={handlePublish}
                    initialMsg={isNew ? `add!(content): created ${title}` : `fix!(content): updated ${title}`}
                    isDraft={isLocalDraft}
                    initialFilename={title}
                />

                <HostKeyTrustDialog
                    probe={sftpTrustProbe}
                    onDismiss={() => { setSftpTrustProbe(null); setSftpPendingAction(null); }}
                    onTrust={async () => {
                        const p = sftpTrustProbe;
                        const act = sftpPendingAction;
                        setSftpTrustProbe(null);
                        setSftpPendingAction(null);
                        if (!p) return;
                        await sftpTrustHostKey(p.host, p.port, p.fingerprint, p.keyType);
                        if (act === 'save') handleSftpSave(false);
                        else loadSftpBody();
                    }}
                />
                <HostKeyMismatchDialog
                    visible={!!sftpMismatch}
                    host={sftpMismatch?.host ?? ''}
                    port={sftpMismatch?.port ?? 22}
                    expectedFingerprint={sftpMismatch?.expectedFingerprint ?? ''}
                    actualFingerprint={sftpMismatch?.actualFingerprint ?? ''}
                    hostKeyType={sftpMismatch?.hostKeyType ?? ''}
                    onDismiss={() => { setSftpMismatch(null); setSftpPendingAction(null); }}
                    onReplace={async () => {
                        const m = sftpMismatch;
                        const act = sftpPendingAction;
                        setSftpMismatch(null);
                        setSftpPendingAction(null);
                        if (!m) return;
                        await sftpTrustHostKey(m.host, m.port, m.actualFingerprint, m.hostKeyType);
                        if (act === 'save') handleSftpSave(false);
                        else loadSftpBody();
                    }}
                />
                <ConfirmDialog
                    visible={!!sftpConflict}
                    destructive
                    title={sftpConflict?.isExistingNewFile ? 'File already exists' : 'File changed on server'}
                    message={
                        sftpConflict?.isExistingNewFile ? (
                            <PaperText variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                                <Em>{fileName}</Em> already exists on the server (modified {formatConflictTime(sftpConflict.remoteModifiedAt)}). Overwrite it or load the server version?
                            </PaperText>
                        ) : (
                            <PaperText variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                                <Em>{fileName}</Em> was modified on the server after you opened it.{'\n\n'}
                                Opened: {formatConflictTime(sftpConflict?.localModifiedAt)}{'\n'}
                                Server: {formatConflictTime(sftpConflict?.remoteModifiedAt)}
                            </PaperText>
                        )
                    }
                    cancelLabel="Cancel"
                    confirmLabel="Overwrite server"
                    onConfirm={() => {
                        setSftpConflict(null);
                        handleSftpSave(true);
                    }}
                    onDismiss={() => setSftpConflict(null)}
                    stackedActions={[
                        {
                            label: 'Overwrite server',
                            icon: 'content-save-alert-outline',
                            tone: 'danger',
                            onPress: () => {
                                setSftpConflict(null);
                                handleSftpSave(true);
                            },
                        },
                        {
                            label: 'Reload from server',
                            icon: 'refresh',
                            tone: 'tonal',
                            onPress: () => {
                                setSftpConflict(null);
                                loadSftpBody(true);
                            },
                        },
                    ]}
                />
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    appbarTitle: { fontSize: 18, fontWeight: 'bold', opacity: 0.8 },
    tabContainer: { paddingBottom: 12 },
    editorContainer: { flex: 1 },
    // Margin (not padding) keeps the text out of Android's edge back-gesture zones, so a back
    // swipe never lands on the text and moves the cursor. Padding would still be part of the input.
    input: { flexGrow: 1, marginHorizontal: 28, paddingHorizontal: 0, paddingTop: 24, paddingBottom: 48, fontSize: 18, lineHeight: 28 },
    codeInput: { fontFamily: 'monospace', fontSize: 15, lineHeight: 28 },
    // Matches Joon's preview box inset (12dp horizontal) so ASCII lines sit at the exact same x/y alignment.
    monoInput: { flexGrow: 1, paddingHorizontal: 12, paddingTop: 16, paddingBottom: 48 },
    monoMeasureProbe: { position: 'absolute', opacity: 0, top: -200, left: 0 },
    // Same width and font metrics as `input`, used to find the cursor's vertical position.
    caretProbe: { position: 'absolute', top: 24, left: 28, right: 28, fontSize: 18, lineHeight: 28, opacity: 0 },
    caretProbeMono: { position: 'absolute', top: 16, left: 12, right: 12, opacity: 0 },
    previewContainer: { flex: 1, padding: 24 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    floatingToolbar: { position: 'absolute', top: 8, right: 16, zIndex: 100 },
    assetsGrid: {
        paddingTop: 8,
        paddingBottom: 100,
    },
    assetRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingHorizontal: ASSET_CONTAINER_PADDING,
    },
    assetColumn: {
        width: ASSET_ITEM_WIDTH,
    },
    assetCard: {
        width: ASSET_ITEM_WIDTH,
        marginVertical: 6,
        borderRadius: 16,
        overflow: 'hidden',
        elevation: 2,
    },
    assetThumbContainer: { position: 'relative' },
    assetImage: { width: '100%' },
    assetIconPlaceholder: {
        width: '100%',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
    },
    assetOverlay: {
        position: 'absolute',
        top: 0,
        right: 0,
        flexDirection: 'row',
        padding: 4
    },
    assetCardName: { fontSize: 11, padding: 4, textAlign: 'center' },
    emptyState: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 40,
    },
    toolbar: {
        flexDirection: 'row',
        paddingHorizontal: 8,
        paddingVertical: 4,
        backgroundColor: 'transparent',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(0,0,0,0.1)',
        alignItems: 'center',
    },
    toolbarItem: {
        margin: 4,
    },
});
