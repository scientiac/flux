import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import * as ExpoSplashScreen from 'expo-splash-screen';
import React, { startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Dimensions, GestureResponderEvent, Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Avatar, Button, Dialog, FAB, Portal, Text, TouchableRipple, useTheme } from 'react-native-paper';
import TopBar from '../components/TopBar';
import SearchField from '../components/SearchField';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmDialog, { Em } from '../components/ConfirmDialog';
import Field from '../components/Field';
import Animated, { Easing, FadeInLeft, FadeInRight, useSharedValue } from 'react-native-reanimated';
import { Draft, useAppContext } from '../context/AppContext';
import ExpressiveLoadingIndicator from '../components/expressive/LoadingIndicator';
import { getToken, rawHeaders } from '../lib/github';
import { dirExists, listDir, moveDir, moveFile, peekBody, putFile, putText, refresh, removeDir, removeFile, requestBody, useBodiesVersion, useRepo } from '../lib/repo-store';
import SlidingTabContainer from '../components/SlidingTabContainer';
import TabSwitcher from '../components/TabSwitcher';
import ExpressiveFab from '../components/expressive/ExpressiveFab';
import { FlashList } from '@shopify/flash-list';
import ItemMenu, { type ItemMenuHandle, type MenuEntry } from '../components/ItemMenu';
import AssetCard, { AssetViewer } from '../components/AssetCard';
import PostCard, { FolderChip } from '../components/PostCard';
import { AssetGridSkeleton, CardGridSkeleton } from '../components/Skeleton';
import { imageSource } from '../lib/asset-path';
import { previewOf, type Preview } from '../lib/post-preview';
import { classifyFile, isEditable, notEditableMessage } from '../lib/file-types';
import { useAppNavigation } from '../hooks/use-app-navigation';

const { width } = Dimensions.get('window');
const COLUMN_COUNT = 2;
const ASSET_SPACING = 12;
const ASSET_CONTAINER_PADDING = 16;
const ASSET_ITEM_WIDTH = (width - (ASSET_CONTAINER_PADDING * 2) - ASSET_SPACING) / COLUMN_COUNT;


// Helper to format relative dates like GitHub/Gmail
const formatRelativeDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 60) return 'Just now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
    if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d ago`;

    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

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
    const theme = useTheme();
    const [localValue, setLocalValue] = useState(initialValue);

    useEffect(() => {
        if (visible) {
            setLocalValue(initialValue);
        }
    }, [visible, initialValue]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>New Asset</Dialog.Title>
            <Dialog.Content>
                <Field
                    label="Filename"
                    value={localValue}
                    onChangeText={setLocalValue}
                    mode="flat"
                    autoFocus
                    style={{ backgroundColor: theme.colors.surfaceVariant }}
                    right={extension ? <Field.Affix text={'.' + extension} /> : null}
                />
                {size ? (
                    <Text variant="bodySmall" style={{ marginTop: 8, opacity: 0.6, textAlign: 'right' }}>
                        File size: {formatBytes(size)}
                    </Text>
                ) : null}
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button mode="contained" onPress={() => onConfirm(localValue)} style={{ borderRadius: 20 }}>Upload</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Sub-component for Rename Dialog
const RenameDialog = ({ visible, onDismiss, onRename, initialValue, title = "Rename", label = "Name" }: { visible: boolean, onDismiss: () => void, onRename: (val: string) => void, initialValue: string, title?: string, label?: string }) => {
    const theme = useTheme();
    const [localValue, setLocalValue] = useState(initialValue);

    useEffect(() => { if (visible) setLocalValue(initialValue); }, [visible, initialValue]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Content>
                <Field
                    label={label}
                    value={localValue}
                    onChangeText={setLocalValue}
                    mode="flat"
                    autoFocus
                    style={[styles.dialogInput, { backgroundColor: theme.colors.surfaceVariant }]}
                    selectionColor={theme.colors.primary}
                    activeUnderlineColor={theme.colors.primary}
                />
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button onPress={() => onRename(localValue)} disabled={!localValue} mode="contained" style={{ borderRadius: 20 }}>Confirm</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Sub-component for New Post Dialog
const NewFileDialog = ({ visible, onDismiss, onCreate, title, label }: { visible: boolean, onDismiss: () => void, onCreate: (val: string) => void, title: string, label: string }) => {
    const theme = useTheme();
    const [localValue, setLocalValue] = useState('');
    useEffect(() => { if (visible) setLocalValue(''); }, [visible]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Content>
                <Field
                    placeholder={label}
                    value={localValue}
                    onChangeText={setLocalValue}
                    mode="flat"
                    autoFocus
                    style={[styles.dialogInput, { backgroundColor: theme.colors.surfaceVariant }]}
                    selectionColor={theme.colors.primary}
                    activeUnderlineColor={theme.colors.primary}
                />
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button onPress={() => onCreate(localValue)} disabled={!localValue} mode="contained" style={{ borderRadius: 20 }}>{title.split(' ')[0]}</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Sub-component for New Draft Dialog
const NewDraftDialog = ({ visible, onDismiss, onCreate, title, repoPath, repoConfig }: { visible: boolean, onDismiss: () => void, onCreate: (title: string, dir: string) => void, title: string, repoPath: string | null, repoConfig: any }) => {
    const theme = useTheme();
    const [localTitle, setLocalTitle] = useState('');
    const [selectedDir, setSelectedDir] = useState('');
    const snap = useRepo(repoPath);
    const isLoadingDirs = !snap?.hasData;
    // Folders come from the cached tree: instant, no request.
    const dirs = useMemo(() => {
        if (!snap || !repoConfig) return [''];
        const prefix = repoConfig.contentDir.replace(/^\/+|\/+$/g, '') + '/';
        const found = new Set<string>();
        for (const p of snap.entries.keys()) {
            if (!p.startsWith(prefix)) continue;
            const rest = p.slice(prefix.length);
            const parts = rest.split('/');
            parts.pop();
            for (let i = 1; i <= parts.length; i++) found.add(parts.slice(0, i).join('/'));
        }
        return ['', ...[...found].sort()];
    }, [snap, repoConfig]);

    useEffect(() => {
        if (visible) {
            setLocalTitle('');
            setSelectedDir('');
        }
    }, [visible]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28, maxHeight: Dimensions.get('window').height * 0.8 }}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Content>
                <Field
                    placeholder="Draft Title"
                    value={localTitle}
                    onChangeText={setLocalTitle}
                    mode="flat"
                    autoFocus
                    style={[styles.dialogInput, { backgroundColor: theme.colors.surfaceVariant, marginBottom: 16 }]}
                    selectionColor={theme.colors.primary}
                    activeUnderlineColor={theme.colors.primary}
                />
                <Text variant="labelMedium" style={{ marginBottom: 8, color: theme.colors.outline }}>Select Directory</Text>
                {isLoadingDirs ? (
                    <ExpressiveLoadingIndicator style={{ margin: 16 }} />
                ) : (
                    <View style={{ maxHeight: 150, borderRadius: 8, overflow: 'hidden', backgroundColor: theme.colors.surfaceVariant }}>
                        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                            {dirs.map((d, i) => (
                                <TouchableRipple key={i} onPress={() => setSelectedDir(d)} style={{ padding: 12, backgroundColor: selectedDir === d ? theme.colors.primaryContainer : 'transparent' }}>
                                    <Text style={{ color: selectedDir === d ? theme.colors.onPrimaryContainer : theme.colors.onSurfaceVariant }}>
                                        {d === '' ? 'Root (Content Directory)' : d}
                                    </Text>
                                </TouchableRipple>
                            ))}
                        </ScrollView>
                    </View>
                )}
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button onPress={() => onCreate(localTitle, selectedDir)} disabled={!localTitle} mode="contained" style={{ borderRadius: 20 }}>Create</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Sub-component for Publish Draft Dialog
const PublishDraftDialog = ({ visible, onDismiss, onPublish, initialTitle }: { visible: boolean, onDismiss: () => void, onPublish: (commitMsg: string) => void, initialTitle: string }) => {
    const theme = useTheme();
    const [commitMsg, setCommitMsg] = useState(`Create ${initialTitle}`);

    useEffect(() => {
        if (visible) {
            setCommitMsg(`add!(content): created ${initialTitle}`);
        }
    }, [visible, initialTitle]);

    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>Publish to GitHub</Dialog.Title>
            <Dialog.Content>
                <Field
                    label="Commit Message"
                    value={commitMsg}
                    onChangeText={setCommitMsg}
                    mode="flat"
                    style={{ backgroundColor: theme.colors.surfaceVariant }}
                />
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button mode="contained" onPress={() => onPublish(commitMsg)} style={{ borderRadius: 20 }}>Push</Button>
            </Dialog.Actions>
        </Dialog>
    );
};


const AssetTypeDialog = ({ visible, onDismiss, onSelect }: { visible: boolean, onDismiss: () => void, onSelect: (type: 'image' | 'video' | 'file') => void }) => {
    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>New Asset</Dialog.Title>
            <Dialog.Content>
                <Text variant="bodyMedium" style={{ marginBottom: 16 }}>Choose the type of asset you want to upload:</Text>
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

// Sub-component for Asset Item







export default function Files() {
    const { config, localDrafts, saveDraft, deleteDraft, showToast } = useAppContext();
    const theme = useTheme();
    const router = useRouter();
    const navigation = useNavigation<any>();

    const [mode, setMode] = useState<'posts' | 'drafts' | 'assets'>('posts');
    // Drives the slide on the UI thread; set synchronously on tap.
    const tabIndex = useSharedValue(0);

    const segmentedButtons = useMemo(() => [
        { value: 'posts', label: 'Posts', icon: 'file-document-outline' },
        { value: 'drafts', label: 'Drafts', icon: 'pencil-box-outline' },
        { value: 'assets', label: 'Assets', icon: 'image-multiple-outline' },
    ], []);

    const repoPath = config.repo;
    const insets = useSafeAreaInsets();
    const repoConfig = repoPath ? config.repoConfigs[repoPath] : null;
    const siteTitle = repoConfig?.siteUrl?.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '') || repoPath?.split('/')[1] || 'Dashboard';

    const [currentDir, setCurrentDir] = useState(''); // relative path within contentDir
    const [dirMotion, setDirMotion] = useState<'in' | 'out' | null>(null);
    const { backToSites } = useAppNavigation();
    // Everything below is derived from the local repo store: no spinners for data we already have.
    const snap = useRepo(repoPath);
    const contentPath = repoConfig ? (currentDir ? `${repoConfig.contentDir}/${currentDir}` : repoConfig.contentDir).replace(/\/+/g, '/') : '';
    const assetsPath = repoConfig
        ? [repoConfig.useStaticFolder !== false ? (repoConfig.staticDir?.replace(/^\/+|\/+$/g, '') || '') : '', repoConfig.assetsDir?.replace(/^\/+|\/+$/g, '') || ''].filter(Boolean).join('/')
        : '';
    const files = useMemo(() => (snap && repoConfig ? listDir(snap, contentPath) : []), [snap, contentPath, repoConfig]);
    const assets = useMemo(() => (snap && repoConfig ? listDir(snap, assetsPath).filter(i => !i._isDir) : []), [snap, assetsPath, repoConfig]);
    const isLoading = !snap?.hasData && (snap?.syncing ?? true);
    const [githubToken, setGithubToken] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const switchTab = useCallback((val: 'posts' | 'drafts' | 'assets') => {
        tabIndex.set(['posts', 'drafts', 'assets'].indexOf(val));
        Haptics.selectionAsync();
        // Re-rendering three lists is the slow part: let it trail the animation.
        startTransition(() => {
            setMode(val);
            setSearchQuery('');
            setCurrentDir('');
        });
    }, [tabIndex]);
    const hasLoadedPosts = !!snap?.hasData || !!snap?.syncedAt;
    const hasLoadedAssets = hasLoadedPosts;

    const [isNewFileVisible, setIsNewFileVisible] = useState(false);
    const [isNewDraftVisible, setIsNewDraftVisible] = useState(false);
    const [isRenameVisible, setIsRenameVisible] = useState(false);
    const [isDeleteVisible, setIsDeleteVisible] = useState(false);
    const [selectedFile, setSelectedFile] = useState<any>(null);

    const [isImageNameVisible, setIsImageNameVisible] = useState(false);
    const [pickedAssetType, setPickedAssetType] = useState<'image' | 'video' | 'file'>('image');
    const [isAssetTypeVisible, setIsAssetTypeVisible] = useState(false);
    const [lastPickedUri, setLastPickedUri] = useState<string | null>(null);
    const [pickedFilename, setPickedFilename] = useState('');
    const [pickedAssetExtension, setPickedAssetExtension] = useState('');
    const [pickedAssetSize, setPickedAssetSize] = useState<number | undefined>();

    const [isPublishDialogVisible, setIsPublishDialogVisible] = useState(false);
    const [selectedDraft, setSelectedDraft] = useState<Draft | null>(null);
    const [isDeleteDraftVisible, setIsDeleteDraftVisible] = useState(false);
    const [isRenameDraftVisible, setIsRenameDraftVisible] = useState(false);

    const [isRenameAssetVisible, setIsRenameAssetVisible] = useState(false);
    const [selectedAsset, setSelectedAsset] = useState<any>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);

    useEffect(() => {
        getToken().then(setGithubToken);
        // Rendered from cache; reveal once the launch transition has settled (fallback timer).
        const hide = () => ExpoSplashScreen.hideAsync();
        const unsub = navigation.addListener('transitionEnd', hide);
        const timer = setTimeout(hide, 450);
        return () => { unsub(); clearTimeout(timer); };
    }, [navigation]);

    // If the folder we're in disappears (deleted/renamed), step up to the nearest one that exists.
    useEffect(() => {
        if (!snap || !repoConfig || !currentDir || dirExists(snap, contentPath)) return;
        setCurrentDir(currentDir.includes('/') ? currentDir.substring(0, currentDir.lastIndexOf('/')) : '');
    }, [snap, repoConfig, currentDir, contentPath]);

    useEffect(() => {
        const onBackPress = () => {
            // If we are inside a subdirectory in posts mode, navigate up
            if (mode === 'posts' && currentDir) {
                setDirMotion('out');
                setCurrentDir(currentDir.includes('/') ? currentDir.substring(0, currentDir.lastIndexOf('/')) : '');
                return true;
            }
            // The site chooser is home: back pops to it.
            if (router.canGoBack()) router.back();
            else router.replace('/');
            return true;
        };

        const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
        return () => subscription.remove();
    }, [mode, currentDir]);

    const syncNow = useCallback(async (force = false) => {
        if (!repoPath || !repoConfig) return;
        if (force) setIsRefreshing(true);
        try {
            await refresh(repoPath, { force, contentDir: repoConfig.contentDir });
        } finally {
            if (force) setIsRefreshing(false);
        }
    }, [repoPath, repoConfig]);

    // Revalidate in the background whenever the screen is shown (throttled inside the store).
    useFocusEffect(
        useCallback(() => {
            syncNow();
        }, [syncNow])
    );

    const handlePublishDraft = useCallback(async (commitMsg: string) => {
        if (!selectedDraft || !repoPath || !repoConfig) return;
        setIsPublishDialogVisible(false);
        // Use drafting title normalized as filename
        const normalized = selectedDraft.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        const extFilename = `${normalized}.md`;
        // Publish to draft's saved directory, fallback to current context, or root
        const draftDir = selectedDraft.dirPath !== undefined
            ? `${repoConfig.contentDir}/${selectedDraft.dirPath}`.replace(/\/+/g, '/').replace(/\/$/, '')
            : (currentDir ? `${repoConfig.contentDir}/${currentDir}` : repoConfig.contentDir).replace(/\/+/g, '/');
        // Edits to an existing post go back over that post; new drafts get a file from their title.
        const cleanPostPath = selectedDraft.sourcePath ?? `${draftDir}/${extFilename}`.replace(/^\/+/, '').replace(/\/+/g, '/');

        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await putText(repoPath, cleanPostPath, selectedDraft.content, commitMsg, `Published ${cleanPostPath.split('/').pop()}`);
        deleteDraft(selectedDraft.id);
        setSelectedDraft(null);
        switchTab('posts');
        showToast('Publishing…', 'info');
    }, [selectedDraft, repoPath, repoConfig, deleteDraft, currentDir, showToast, switchTab]);

    const handleAction = useCallback(() => {
        if (mode === 'posts') setIsNewFileVisible(true);
        else if (mode === 'drafts') setIsNewDraftVisible(true);
        else if (mode === 'assets') setIsAssetTypeVisible(true);
    }, [mode]);

    const handleCreateDraft = useCallback(async (title: string, dirPath: string) => {
        if (!repoConfig) return;
        const id = Date.now().toString();
        const date = new Date().toISOString().split('T')[0];

        // Use custom template or fallback
        let template = repoConfig.postTemplate || "+++  \ntitle: {{title}}  \ndate: {{date}}  \ntime: {{time}}  \n+++\n\n";
        const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
        template = template.replace(/{{title}}/g, title).replace(/{{date}}/g, date).replace(/{{time}}/g, time);

        await saveDraft({
            id,
            title: title || 'New Draft',
            content: template,
            lastModified: new Date().toISOString(),
            repoPath: repoPath || '',
            dirPath: dirPath || ''
        });
        setIsNewDraftVisible(false);
        router.push(`/editor/draft_${id}?new=true`);
    }, [repoConfig, repoPath, saveDraft, router]);

    const handleCreateFile = useCallback(async (name: string) => {
        if (!repoConfig) return;
        const normalized = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        const cleanName = `${normalized}.md`;
        // Create in the current directory
        const dirPath = currentDir
            ? `${repoConfig.contentDir}/${currentDir}`.replace(/\/+/g, '/')
            : repoConfig.contentDir;
        const path = `${dirPath}/${cleanName}`;
        setIsNewFileVisible(false);
        router.push(`/editor/${encodeURIComponent(path)}?new=true&title=${encodeURIComponent(name)}`);
    }, [repoConfig, router, currentDir]);

    const handleDeleteFile = useCallback(() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        if (!selectedFile || !repoPath) return;
        if (selectedFile._isDir) {
            removeDir(repoPath, selectedFile.path, `fix!(content): deleted ${selectedFile.path} (recursive)`, `Deleted ${selectedFile.name}`);
        } else {
            removeFile(repoPath, selectedFile.path, `fix!(content): deleted ${selectedFile.name}`, `Deleted ${selectedFile.name}`);
            // If only a .gitkeep is left in the folder, remove it too so the folder disappears.
            const parentDir = selectedFile.path.substring(0, selectedFile.path.lastIndexOf('/'));
            if (parentDir && snap) {
                const rest = listDir(snap, parentDir).filter(f => f.path !== selectedFile.path);
                if (rest.length === 1 && rest[0].name === '.gitkeep') {
                    removeFile(repoPath, rest[0].path, `fix!(content): removed empty directory ${parentDir}`);
                }
            }
        }
        setIsDeleteVisible(false);
        setSelectedFile(null);
    }, [selectedFile, repoPath, snap]);

    const handleRenameDraft = async (newTitle: string) => {
        if (!selectedDraft || !newTitle) return;
        await saveDraft({
            ...selectedDraft,
            title: newTitle,
            lastModified: new Date().toISOString()
        });
        setIsRenameDraftVisible(false);
        setSelectedDraft(null);
        showToast(`Renamed draft to ${newTitle}`, 'success');
    };

    const handleRenameDir = useCallback((newName: string) => {
        if (!selectedFile || !newName || !repoPath || !repoConfig) return;
        setIsRenameVisible(false);
        if (newName !== selectedFile.name) {
            const oldDirPath = selectedFile.path.replace(/^\/+|\/+$/g, '');
            const parentPath = oldDirPath.includes('/') ? oldDirPath.substring(0, oldDirPath.lastIndexOf('/')) : '';
            const newDirPath = parentPath ? `${parentPath}/${newName}`.replace(/\/+/g, '/') : newName;
            moveDir(repoPath, oldDirPath, newDirPath, `fix!(content): renamed directory ${selectedFile.name} to ${newName}`, `Renamed to ${newName}`);
        }
        setSelectedFile(null);
    }, [selectedFile, repoPath, repoConfig]);

    const handleRenameFile = useCallback((newName: string) => {
        if (!selectedFile || !newName || !repoPath || !repoConfig) return;
        if (selectedFile._isDir) return handleRenameDir(newName);

        // Preserve the original extension if the user doesn't provide one
        const originalExt = selectedFile.name.includes('.') ? selectedFile.name.substring(selectedFile.name.lastIndexOf('.')) : '';
        const cleanName = newName.includes('.') ? newName : `${newName}${originalExt}`;
        setIsRenameVisible(false);
        if (cleanName !== selectedFile.name) {
            const parentDir = selectedFile.path.includes('/') ? selectedFile.path.substring(0, selectedFile.path.lastIndexOf('/')) : '';
            const newPath = parentDir ? `${parentDir}/${cleanName}`.replace(/\/+/g, '/') : cleanName;
            moveFile(repoPath, selectedFile.path, newPath, `fix!(content): renamed ${selectedFile.name} to ${cleanName}`, `Renamed to ${cleanName}`);
        }
        setSelectedFile(null);
    }, [selectedFile, repoPath, repoConfig, handleRenameDir]);

    const handleDeleteAsset = useCallback(() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        if (selectedAsset && repoPath) {
            removeFile(repoPath, selectedAsset.path, `fix!(assets): deleted ${selectedAsset.name}`, `Deleted ${selectedAsset.name}`);
        }
        setIsDeleteVisible(false);
        setSelectedAsset(null);
    }, [selectedAsset, repoPath]);

    const handleRenameAsset = (newName: string) => {
        if (!selectedAsset || !newName || !repoPath || !repoConfig) return;
        const ext = selectedAsset.name.split('.').pop();
        const cleanName = newName.includes('.') ? newName : `${newName}.${ext}`;
        const parentDir = selectedAsset.path.includes('/') ? selectedAsset.path.substring(0, selectedAsset.path.lastIndexOf('/')) : '';
        const newPath = parentDir ? `${parentDir}/${cleanName}`.replace(/\/+/g, '/') : cleanName;
        setIsRenameVisible(false);
        if (newPath !== selectedAsset.path) {
            moveFile(repoPath, selectedAsset.path, newPath, `fix!(assets): renamed ${selectedAsset.name}`, `Renamed to ${cleanName}`);
        }
        setSelectedAsset(null);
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

    const confirmAssetUpload = useCallback((name: string) => {
        if (!lastPickedUri || !name || !repoPath || !repoConfig) return;
        setIsImageNameVisible(false);
        const finalName = name.endsWith(`.${pickedAssetExtension}`) ? name : `${name}.${pickedAssetExtension}`;
        const newPath = `${assetsPath}/${finalName}`.replace(/^\/+/, '').replace(/\/+/g, '/');
        try {
            putFile(repoPath, newPath, lastPickedUri, `add!(assets): uploaded asset ${finalName}`, `Uploaded ${finalName}`);
        } catch (e: any) {
            showToast(`Couldn't add file: ${e.message}`, 'error');
        }
        setLastPickedUri(null);
        setPickedFilename('');
    }, [lastPickedUri, pickedAssetExtension, repoPath, repoConfig, assetsPath, showToast]);

    const handleRefreshPosts = useCallback(() => syncNow(true), [syncNow]);
    const handleRefreshAssets = handleRefreshPosts;

    const postKeyExtractor = useCallback((item: any) => item.path, []);
    const assetKeyExtractor = useCallback((item: any) => item.sha, []);
    const draftKeyExtractor = useCallback((item: any) => item.id, []);

    const assetHeaders = useMemo(() => rawHeaders(githubToken), [githubToken]);

    const handleDirPress = useCallback((dirName: string) => {
        Haptics.selectionAsync();
        setDirMotion('in');
        const newDir = currentDir ? `${currentDir}/${dirName}` : dirName;
        setCurrentDir(newDir);
    }, [currentDir]);

    const handleNavigateUp = useCallback(() => {
        setDirMotion('out');
        const parentDir = currentDir.includes('/') ? currentDir.substring(0, currentDir.lastIndexOf('/')) : '';
        setCurrentDir(parentDir);
    }, [currentDir]);


    type MenuCtx = { type: 'post' | 'draft' | 'asset' | 'dir'; item: any };
    const menuRef = React.useRef<ItemMenuHandle<MenuCtx>>(null);

    // Opening the menu touches no screen state (only the menu re-renders), so it appears instantly.
    const openMenu = useCallback((event: GestureResponderEvent, type: MenuCtx['type'], item: any) => {
        Haptics.selectionAsync();
        menuRef.current?.open({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }, { type, item });
    }, []);

    const menuEntries = useCallback((ctx: MenuCtx): MenuEntry[] => [
        ...(ctx.type === 'draft' ? [{ key: 'publish', title: 'Publish', icon: 'cloud-upload-outline' }] : []),
        { key: 'rename', title: 'Rename', icon: 'cursor-text' },
        { key: 'delete', title: 'Delete', icon: 'delete-outline', destructive: true },
    ], []);

    const menuTitle = useCallback(({ type, item }: MenuCtx) => (type === 'draft' ? item.title || 'Untitled draft' : item.name), []);

    const onMenuSelect = useCallback((key: string, { type, item }: MenuCtx) => {
        if (type === 'draft') {
            setSelectedDraft(item);
            if (key === 'publish') setIsPublishDialogVisible(true);
            else if (key === 'rename') setIsRenameDraftVisible(true);
            else setIsDeleteDraftVisible(true);
        } else if (type === 'asset') {
            setSelectedAsset(item);
            if (key === 'rename') setIsRenameAssetVisible(true);
            else setIsDeleteVisible(true);
        } else {
            setSelectedFile(item);
            if (key === 'rename') setIsRenameVisible(true);
            else setIsDeleteVisible(true);
        }
    }, []);

    // One renderer per list. (A shared renderer that switched on the current tab drew posts as
    // asset tiles whenever the hidden Posts list re-rendered while the Assets tab was active.)
    // Keep-style cards. Previews come from post bodies already cached on the device.
    const bodiesVersion = useBodiesVersion();
    const renderPostCard = ({ item }: { item: any }) => {
        const kind = classifyFile(item.name);
        let preview: Preview | null = { text: '' };
        let image: { uri: string; headers?: Record<string, string> } | undefined;
        if (kind === 'markdown' || kind === 'text') {
            const body = peekBody(item.sha);
            if (body === null) {
                preview = null;
                if (repoPath) requestBody(repoPath, item.sha);
            } else if (kind === 'markdown') {
                preview = previewOf(item.sha, body);
                if (preview.image && repoPath) image = imageSource(preview.image, repoPath, snap, repoConfig, assetHeaders);
            } else {
                preview = { text: body.slice(0, 300) };
            }
        } else if (kind === 'image') {
            image = { uri: item.download_url, headers: item.download_url?.startsWith('https://api.github.com') ? assetHeaders : undefined };
        }
        return (
            <PostCard
                label={item.name}
                preview={preview}
                image={image}
                imageName={kind === 'markdown' ? preview?.image : item.name}
                icon={kind === 'markdown' ? undefined : 'file-outline'}
                meta={draftedPaths.has(item.path) ? 'Unpublished draft' : item.lastModified ? formatRelativeDate(item.lastModified) : undefined}
                metaAccent={draftedPaths.has(item.path)}
                pending={item.isPending}
                onMenu={(e) => openMenu(e, 'post', item)}
                onPress={isEditable(kind)
                    ? () => router.push(`/editor/${encodeURIComponent(item.path)}`)
                    : () => { showToast(notEditableMessage(kind, item.name), 'info'); }
                }
            />
        );
    };

    const [viewingAsset, setViewingAsset] = useState<any>(null);
    const assetSource = (item: any) => (item.download_url
        ? { uri: item.download_url, headers: item.download_url.startsWith('https://api.github.com') ? assetHeaders : undefined }
        : undefined);
    const renderAssetCard = ({ item }: { item: any }) => (
        <AssetCard
            name={item.name}
            cacheKey={item.sha}
            source={assetSource(item)}
            size={item.size}
            pending={item.isPending}
            onPress={() => setViewingAsset(item)}
            onMenu={(e) => openMenu(e, 'asset', item)}
        />
    );

    const renderDraftCard = ({ item }: { item: any }) => {
        const preview = previewOf(`draft:${item.id}:${item.lastModified}`, item.content || '');
        const image = preview.image && repoPath ? imageSource(preview.image, repoPath, snap, repoConfig, assetHeaders) : undefined;
        const slug = item.sourcePath
            ? item.sourcePath.split('/').pop()!
            : (item.title ? item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : 'untitled') + '.md';
        return (
            <PostCard
                label={slug}
                preview={preview}
                image={image}
                imageName={preview.image}
                meta={item.sourcePath
                    ? `Edit of ${item.sourcePath.split('/').pop()} · ${formatRelativeDate(item.lastModified)}`
                    : `${formatRelativeDate(item.lastModified)}${item.dirPath ? ` · ${item.dirPath}` : ''}`}
                onMenu={(e) => openMenu(e, 'draft', item)}
                onPress={() => router.push(`/editor/draft_${item.id}`)}
            />
        );
    };

    const filteredFiles = useMemo(() => {
        let filtered = files.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase()));
        // Apply file visibility settings
        if (!repoConfig?.showAdvancedFiles) {
            // Only show markdown files and directories, and hide dotfiles
            filtered = filtered.filter(f => (f._isDir || f.name.match(/\.(md|markdown)$/i)) && !f.name.startsWith('.'));
        }
        // Sort: directories first (alphabetical), then files
        const dirs = filtered.filter(f => f._isDir).sort((a: any, b: any) => a.name.localeCompare(b.name));
        const posts = filtered.filter(f => !f._isDir);

        if (repoConfig?.sortBy === 'recency') {
            posts.sort((a: any, b: any) => {
                const dateA = a.lastModified ? new Date(a.lastModified).getTime() : 0;
                const dateB = b.lastModified ? new Date(b.lastModified).getTime() : 0;
                return dateB - dateA;
            });
        } else {
            posts.sort((a: any, b: any) => a.name.localeCompare(b.name));
        }

        return [...dirs, ...posts];
    }, [files, searchQuery, repoConfig?.showAdvancedFiles, repoConfig?.sortBy]);
    // Posts that have unpublished edits sitting in Drafts.
    const draftedPaths = useMemo(
        () => new Set(localDrafts.filter(d => d.repoPath === repoPath && d.sourcePath).map(d => d.sourcePath!)),
        [localDrafts, repoPath],
    );
    // Re-render cards when previews arrive or a post gains/loses its draft marker.
    const postsExtra = useMemo(() => ({ bodiesVersion, draftedPaths }), [bodiesVersion, draftedPaths]);
    const postFolders = useMemo(() => filteredFiles.filter(f => f._isDir), [filteredFiles]);
    const postCards = useMemo(() => filteredFiles.filter(f => !f._isDir), [filteredFiles]);
    const filteredAssets = useMemo(() => assets.filter(a => a.name.toLowerCase().includes(searchQuery.toLowerCase())), [assets, searchQuery]);
    const filteredDrafts = useMemo(() => {
        const filtered = localDrafts.filter(d =>
            ((d.title ?? '').toLowerCase().includes(searchQuery.toLowerCase()) || (d.content ?? '').toLowerCase().includes(searchQuery.toLowerCase())) &&
            d.repoPath === repoPath
        );

        if (repoConfig?.sortBy === 'recency') {
            return [...filtered].sort((a: any, b: any) => {
                const dateA = a.lastModified ? new Date(a.lastModified).getTime() : 0;
                const dateB = b.lastModified ? new Date(b.lastModified).getTime() : 0;
                return dateB - dateA;
            });
        }

        return filtered.sort((a, b) => a.title.localeCompare(b.title));
    }, [localDrafts, searchQuery, repoPath, repoConfig?.sortBy]);

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                large
                title={siteTitle}
                actions={[
                    { icon: 'swap-horizontal', label: 'Switch site', onPress: backToSites },
                    {
                        icon: 'cog-outline',
                        label: 'Site settings (hold for all files)',
                        onPress: () => router.push('/config?from=dashboard'),
                        onLongPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); router.push('/advanced-files'); },
                    },
                ]}
            />

            <View style={styles.tabContainer}>
                <TabSwitcher
                    value={mode}
                    onChange={switchTab as (v: string) => void}
                    buttons={segmentedButtons}
                    style={{ marginHorizontal: 16 }}
                />
            </View>

            <SearchField value={searchQuery} onChangeText={setSearchQuery} placeholder={`Search ${mode}`} />

            <View style={styles.content}>
                <SlidingTabContainer index={tabIndex} selectedIndex={['posts', 'drafts', 'assets'].indexOf(mode)}>
                    {/* Posts Tab. Re-keyed per folder: entering a folder eases the list in from
                        the right, going up eases it in from the left. */}
                    <Animated.View
                        key={contentPath}
                        style={{ flex: 1 }}
                        entering={dirMotion === 'in' ? FadeInRight.duration(220).easing(Easing.out(Easing.cubic)) : dirMotion === 'out' ? FadeInLeft.duration(220).easing(Easing.out(Easing.cubic)) : undefined}
                    >
                        <FlashList
                            masonry
                            numColumns={2}
                            data={postCards}
                            extraData={postsExtra}
                            keyExtractor={postKeyExtractor}
                            renderItem={renderPostCard}
                            contentContainerStyle={styles.cardGrid}
                            refreshControl={
                                <RefreshControl
                                    refreshing={isRefreshing && mode === 'posts'}
                                    onRefresh={handleRefreshPosts}
                                    colors={[theme.colors.primary]}
                                    progressBackgroundColor={theme.colors.surface}
                                />
                            }
                            ListHeaderComponent={postFolders.length ? (
                                <View style={styles.folderRow}>
                                    {postFolders.map(d => (
                                        <FolderChip key={d.path} name={d.name} onPress={() => handleDirPress(d.name)} onMenu={(e) => openMenu(e, 'dir', d)} />
                                    ))}
                                </View>
                            ) : null}
                            ListEmptyComponent={
                                isLoading ? (
                                    <CardGridSkeleton />
                                ) : (hasLoadedPosts && postFolders.length === 0 ? (
                                    <View style={styles.emptyState}>
                                        <Avatar.Icon size={64} icon="file-search-outline" style={{ backgroundColor: 'transparent' }} color={theme.colors.outline} />
                                        <Text variant="bodyLarge" style={{ color: theme.colors.outline, marginTop: 16 }}>No posts found.</Text>
                                    </View>
                                ) : null)
                            }
                        />
                    </Animated.View>

                    {/* Drafts Tab */}
                    <View style={{ flex: 1 }}>
                        <FlashList
                            masonry
                            numColumns={2}
                            data={filteredDrafts}
                            keyExtractor={draftKeyExtractor}
                            renderItem={renderDraftCard}
                            contentContainerStyle={styles.cardGrid}
                            ListEmptyComponent={<View style={styles.emptyState}><Avatar.Icon size={64} icon="pencil-outline" style={{ backgroundColor: 'transparent' }} color={theme.colors.outline} /><Text variant="bodyLarge" style={{ color: theme.colors.outline, marginTop: 16 }}>No drafts yet.</Text></View>}
                        />
                    </View>

                    {/* Assets Tab */}
                    <View style={{ flex: 1 }}>
                        <FlashList
                            masonry
                            numColumns={2}
                            data={filteredAssets}
                            keyExtractor={assetKeyExtractor}
                            renderItem={renderAssetCard}
                            contentContainerStyle={styles.cardGrid}
                            refreshControl={
                                <RefreshControl
                                    refreshing={isRefreshing && mode === 'assets'}
                                    onRefresh={handleRefreshAssets}
                                    colors={[theme.colors.primary]}
                                    progressBackgroundColor={theme.colors.surface}
                                />
                            }
                            ListEmptyComponent={
                                isLoading ? (
                                    <AssetGridSkeleton />
                                ) : (hasLoadedAssets ? (
                                    <View style={styles.emptyState}>
                                        <Avatar.Icon size={64} icon="image-off-outline" style={{ backgroundColor: 'transparent' }} color={theme.colors.outline} />
                                        <Text variant="bodyLarge" style={{ color: theme.colors.outline, marginTop: 16 }}>No assets found.</Text>
                                    </View>
                                ) : undefined)
                            }
                        />
                    </View>
                </SlidingTabContainer>
            </View>

            <Portal>
                <ItemMenu ref={menuRef} entriesFor={menuEntries} onSelect={onMenuSelect} titleFor={menuTitle} />
                <AssetViewer
                    asset={viewingAsset ? { name: viewingAsset.name, size: viewingAsset.size, source: assetSource(viewingAsset) } : null}
                    onDismiss={() => setViewingAsset(null)}
                />

                <NewFileDialog
                    visible={isNewFileVisible}
                    onDismiss={() => setIsNewFileVisible(false)}
                    onCreate={handleCreateFile}
                    title="New Post"
                    label="Title"
                />

                <NewDraftDialog
                    visible={isNewDraftVisible}
                    onDismiss={() => setIsNewDraftVisible(false)}
                    onCreate={handleCreateDraft}
                    title="New Draft"
                    repoPath={repoPath}
                    repoConfig={repoConfig}
                />

                <AssetTypeDialog
                    visible={isAssetTypeVisible}
                    onDismiss={() => setIsAssetTypeVisible(false)}
                    onSelect={handlePickAsset}
                />

                <ImageNameDialog
                    visible={isImageNameVisible}
                    onDismiss={() => setIsImageNameVisible(false)}
                    onConfirm={confirmAssetUpload}
                    initialValue={pickedFilename}
                    extension={pickedAssetExtension}
                    size={pickedAssetSize}
                />

                <RenameDialog
                    visible={isRenameVisible}
                    onDismiss={() => setIsRenameVisible(false)}
                    onRename={handleRenameFile}
                    initialValue={selectedFile?.name?.replace('.md', '') || ''}
                    title={selectedFile?._isDir ? 'Rename Directory' : 'Rename Post'}
                />

                <RenameDialog
                    visible={isRenameAssetVisible}
                    onDismiss={() => setIsRenameAssetVisible(false)}
                    onRename={handleRenameAsset}
                    initialValue={selectedAsset?.name?.split('.')[0] || ''}
                    title="Rename Asset"
                />

                <RenameDialog
                    visible={isRenameDraftVisible}
                    onDismiss={() => setIsRenameDraftVisible(false)}
                    onRename={handleRenameDraft}
                    initialValue={selectedDraft?.title || ''}
                    title="Rename Draft"
                    label="Draft Title"
                />

                <ConfirmDialog
                    visible={isDeleteVisible}
                    destructive
                    holdToConfirm={mode !== 'assets' && !!selectedFile?._isDir}
                    title={mode === 'assets' ? 'Delete asset?' : selectedFile?._isDir ? 'Delete folder?' : 'Delete post?'}
                    message={
                        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                            <Em>{mode === 'assets' ? selectedAsset?.name : selectedFile?.name}</Em>
                            {mode !== 'assets' && selectedFile?._isDir ? ' and everything inside it will be deleted.' : ' will be deleted.'}
                        </Text>
                    }
                    confirmLabel="Delete"
                    onDismiss={() => setIsDeleteVisible(false)}
                    onConfirm={() => (mode === 'assets' ? handleDeleteAsset() : handleDeleteFile())}
                />
                <ConfirmDialog
                    visible={isDeleteDraftVisible}
                    destructive
                    title="Delete draft?"
                    message={<Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}><Em>{selectedDraft?.title || 'Untitled'}</Em> will be deleted from this device.</Text>}
                    confirmLabel="Delete"
                    onDismiss={() => setIsDeleteDraftVisible(false)}
                    onConfirm={async () => {
                        if (selectedDraft) await deleteDraft(selectedDraft.id);
                        setIsDeleteDraftVisible(false);
                        setSelectedDraft(null);
                    }}
                />

                <PublishDraftDialog
                    visible={isPublishDialogVisible}
                    onDismiss={() => setIsPublishDialogVisible(false)}
                    initialTitle={selectedDraft?.title || ''}
                    onPublish={handlePublishDraft}
                />
            </Portal>

            {/* Expressive FAB stack: small secondary actions above the primary extended FAB. */}
            <View style={[styles.fabContainer, { bottom: 16 + insets.bottom }]}>
                {currentDir !== '' && mode === 'posts' && (
                    <FAB size="small" variant="surface" icon="arrow-up" accessibilityLabel="Up one folder" onPress={handleNavigateUp} />
                )}
                <FAB
                    variant="tertiary"
                    icon="web"
                    accessibilityLabel="Open site (hold for GitHub)"
                    onPress={() => Linking.openURL(repoConfig?.siteUrl || `https://github.com/${repoPath}`)}
                    onLongPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        Linking.openURL(`https://github.com/${repoPath}`);
                    }}
                />
                <ExpressiveFab
                    icon={mode === 'assets' ? 'image-plus' : mode === 'drafts' ? 'pencil-plus' : 'plus'}
                    label={mode === 'posts' ? 'New Post' : mode === 'drafts' ? 'New Draft' : 'Upload'}
                    onPress={handleAction}
                />
            </View>
        </View >
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { flex: 1 },
    searchContainer: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 16,
    },
    searchbar: {
        borderRadius: 28,
        backgroundColor: 'rgba(0,0,0,0.03)',
        height: 52,
        elevation: 0,
    },
    searchbarInput: {
        minHeight: 0,
        alignSelf: 'center',
    },
    dialogInput: {
        backgroundColor: 'rgba(0,0,0,0.03)',
        marginTop: 8,
    },
    swipeableContainer: {
        overflow: 'visible',
    },
    ripple: {
        overflow: 'hidden',
    },
    listItemWrapper: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(0,0,0,0.08)',
    },
    listItem: {
        paddingVertical: 18,
        paddingHorizontal: 12,
    },
    listItemTitle: { fontSize: 17, fontWeight: '600' },
    listItemSubtitle: { fontSize: 13, opacity: 0.6, marginTop: 2 },
    emptyState: { flex: 1, padding: 64, alignItems: 'center', justifyContent: 'center' },
    fabContainer: { position: 'absolute', right: 16, alignItems: 'flex-end', gap: 12 },
    fabContent: {
        elevation: 4,
    },
    tabContainer: {
        paddingBottom: 12,
    },
    assetList: {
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
        padding: 2
    },
    assetName: { fontSize: 11, fontWeight: '500', textAlign: 'center' },
    cardGrid: { paddingHorizontal: 11, paddingTop: 0, paddingBottom: 100 },
    folderRow: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: 4, paddingBottom: 4 },
    draftList: {
        paddingHorizontal: 16,
        paddingTop: 4,
        paddingBottom: 100,
    },
    draftCardWrapper: {
        marginBottom: 12,
        borderRadius: 16,
    },
    draftCard: {
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
    },
    draftHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 0,
    },
    draftTitle: {
        flex: 1,
        fontWeight: 'bold',
        paddingBottom: 0,
        marginBottom: 0,
    },
    draftSnippet: {
        opacity: 0.7,
        marginBottom: 8,
        lineHeight: 18,
    },
    draftDate: {
        opacity: 0.5,
        marginTop: -10,
        marginBottom: 10,
    },
    rightActionContainer: { width: 100, paddingVertical: 8, paddingRight: 12 },
    leftActionContainer: { width: 100, paddingVertical: 8, paddingLeft: 12 },
    actionButton: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 50,
        elevation: 2,
    }
});
