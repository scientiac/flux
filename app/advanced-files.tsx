import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { memo, useCallback, useEffect, useState } from 'react';
import { BackHandler, Dimensions, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Button, Dialog, Divider, FAB, IconButton, Portal, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import TopBar from '../components/TopBar';
import SearchField from '../components/SearchField';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmDialog, { Em } from '../components/ConfirmDialog';
import Field from '../components/Field';
import ItemMenu, { type ItemMenuHandle, type MenuEntry } from '../components/ItemMenu';
import { RowSkeleton } from '../components/Skeleton';
import { useAppContext } from '../context/AppContext';
import { classifyFile, isEditable, notEditableMessage } from '../lib/file-types';
import { copyPath, listDir, moveDir, moveFile, putFile, putText, refresh, removeDir, removeFile, useRepo } from '../lib/repo-store';

const { width } = Dimensions.get('window');

// Formatter for relative dates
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

const formatBytes = (bytes: number) => {
    if (!bytes || bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const frontTruncate = (text: string, maxLength: number) => {
    if (text.length <= maxLength) return text;
    return '...' + text.slice(-(maxLength - 3));
};

// Reusable Dialogs
const RenameDialog = ({ visible, onDismiss, onRename, initialValue, title = "Rename", label = "Name" }: { visible: boolean, onDismiss: () => void, onRename: (val: string) => void, initialValue: string, title?: string, label?: string }) => {
    const theme = useTheme();
    const [localValue, setLocalValue] = useState(initialValue);
    useEffect(() => { if (visible) setLocalValue(initialValue); }, [visible, initialValue]);
    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Content>
                <Field label={label} value={localValue} onChangeText={setLocalValue} mode="flat" autoFocus style={{ backgroundColor: theme.colors.surfaceVariant }} />
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button onPress={() => onRename(localValue)} disabled={!localValue} mode="contained" style={{ borderRadius: 20 }}>Confirm</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

const NewMarkdownDialog = ({ visible, onDismiss, onCreate }: { visible: boolean, onDismiss: () => void, onCreate: (val: string) => void }) => {
    const theme = useTheme();
    const [localValue, setLocalValue] = useState('');
    useEffect(() => { if (visible) setLocalValue(''); }, [visible]);
    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>New File</Dialog.Title>
            <Dialog.Content>
                <Field
                    label="Filename"
                    value={localValue}
                    onChangeText={setLocalValue}
                    autoFocus
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="notes.md, config.toml, style.css…"
                />
                <Text variant="bodySmall" style={{ marginTop: 8, opacity: 0.6 }}>Any text file. Names without an extension get .md.</Text>
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button onPress={() => onCreate(localValue)} disabled={!localValue} mode="contained" style={{ borderRadius: 20 }}>Create</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

const ImageNameDialog = ({ visible, onDismiss, onConfirm, initialValue, extension, size }: { visible: boolean, onDismiss: () => void, onConfirm: (val: string) => void, initialValue: string, extension: string, size?: number }) => {
    const theme = useTheme();
    const [localValue, setLocalValue] = useState(initialValue);
    useEffect(() => { if (visible) setLocalValue(initialValue); }, [visible, initialValue]);
    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
            <Dialog.Title>New Asset</Dialog.Title>
            <Dialog.Content>
                <Field label="Filename" value={localValue} onChangeText={setLocalValue} mode="flat" autoFocus style={{ backgroundColor: theme.colors.surfaceVariant }} right={extension ? <Field.Affix text={'.' + extension} /> : null} />
                {size ? (
                    <Text variant="bodySmall" style={{ marginTop: 8, opacity: 0.6, textAlign: 'right' }}>File size: {formatBytes(size)}</Text>
                ) : null}
            </Dialog.Content>
            <Dialog.Actions>
                <Button onPress={onDismiss}>Cancel</Button>
                <Button mode="contained" onPress={() => onConfirm(localValue)} style={{ borderRadius: 20 }}>Upload</Button>
            </Dialog.Actions>
        </Dialog>
    );
};

// Item Renderers
const FileItem = memo(({ item, onMenuPress, onPress }: { item: any, onMenuPress: (e: any) => void, onPress: () => void }) => {
    const theme = useTheme();
    const isDir = item.type === 'dir';
    return (
        <Surface elevation={1} style={{ borderRadius: 16, overflow: 'hidden', marginVertical: 4, marginHorizontal: 16, backgroundColor: isDir ? theme.colors.surfaceVariant : theme.colors.surface }}>
            <TouchableRipple onPress={onPress} style={{ flex: 1 }} rippleColor={theme.colors.onSurfaceVariant + '1F'} borderless={true}>
                <View style={styles.itemCard}>
                    <View style={styles.itemHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                            <MaterialCommunityIcons
                                name={isDir ? "folder" : "file-outline"}
                                size={24}
                                color={isDir ? theme.colors.primary : theme.colors.outline}
                                style={{ marginRight: 12 }}
                            />
                            <Text variant="titleMedium" numberOfLines={1} style={{ flex: 1, fontWeight: isDir ? '700' : '400' }}>{item.name}</Text>
                        </View>
                        <IconButton
                            icon="dots-vertical"
                            size={20}
                            onPress={onMenuPress}
                        />
                    </View>
                </View>
            </TouchableRipple>
        </Surface>
    );
});

export default function AdvancedFiles() {
    const theme = useTheme();
    const router = useRouter();
    const { repo: repoParam } = useLocalSearchParams();
    const { config, showToast } = useAppContext();
    const repoPath = (repoParam as string) || config.repo;

    const [currentPath, setCurrentPath] = useState('');
    // Listed straight from the cached repo tree: folders open instantly, edits apply optimistically.
    const snap = useRepo(repoPath);
    const items = React.useMemo(() => {
        if (!snap) return [];
        return listDir(snap, currentPath).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
    }, [snap, currentPath]);
    const isLoading = !snap?.hasData;
    const [isRefreshing, setIsRefreshing] = useState(false);

    // Dialog States
    const [isRenameVisible, setIsRenameVisible] = useState(false);
    const [isDeleteVisible, setIsDeleteVisible] = useState(false);
    const [isNewFileVisible, setIsNewFileVisible] = useState(false);
    const [isNewDirVisible, setIsNewDirVisible] = useState(false);
    const [isUploadNameVisible, setIsUploadNameVisible] = useState(false);
    const [selectedItem, setSelectedItem] = useState<any>(null);
    const [lastPickedUri, setLastPickedUri] = useState<string | null>(null);
    const [pickedAssetExtension, setPickedAssetExtension] = useState('');
    const [pickedAssetSize, setPickedAssetSize] = useState<number | undefined>();
    const [searchQuery, setSearchQuery] = useState('');
    const [fabOpen, setFabOpen] = useState(false);
    const insets = useSafeAreaInsets();
    const [clipboard, setClipboard] = useState<{ item: any, action: 'copy' | 'move' } | null>(null);
    const menuRef = React.useRef<ItemMenuHandle<any>>(null);
    const menuEntries = useCallback((): MenuEntry[] => [
        { key: 'copy', title: 'Copy', icon: 'content-copy' },
        { key: 'move', title: 'Move', icon: 'file-move-outline' },
        { key: 'rename', title: 'Rename', icon: 'cursor-text' },
        { key: 'delete', title: 'Delete', icon: 'delete-outline', destructive: true },
    ], []);

    const filteredItems = React.useMemo(() => {
        if (!searchQuery) return items;
        return items.filter(item => item.name.toLowerCase().includes(searchQuery.toLowerCase()));
    }, [items, searchQuery]);

    const fetchItems = useCallback(async (isRefresh = false) => {
        if (!repoPath) return;
        if (isRefresh) setIsRefreshing(true);
        try {
            await refresh(repoPath, { force: isRefresh });
        } finally {
            setIsRefreshing(false);
        }
    }, [repoPath]);

    useEffect(() => { fetchItems(); }, [fetchItems]);

    const handleBack = useCallback(() => {
        if (currentPath === '') {
            router.back();
            return true;
        }
        const parts = currentPath.split('/');
        parts.pop();
        setCurrentPath(parts.join('/'));
        return true;
    }, [currentPath, router]);

    useEffect(() => {
        const backHandler = BackHandler.addEventListener('hardwareBackPress', handleBack);
        return () => backHandler.remove();
    }, [handleBack]);

    const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

    const handleRename = (newName: string) => {
        if (!selectedItem || !repoPath || !newName) return;
        setIsRenameVisible(false);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const newPath = join(currentPath, newName);
        if (newPath !== selectedItem.path) {
            const msg = `fix!(repo): renamed ${selectedItem.name} to ${newName}`;
            if (selectedItem.type === 'dir') moveDir(repoPath, selectedItem.path, newPath, msg, `Renamed to ${newName}`);
            else moveFile(repoPath, selectedItem.path, newPath, msg, `Renamed to ${newName}`);
        }
        setSelectedItem(null);
    };

    const handleDelete = () => {
        if (!selectedItem || !repoPath) return;
        setIsDeleteVisible(false);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        if (selectedItem.type === 'dir') removeDir(repoPath, selectedItem.path, `fix!(repo): deleted ${selectedItem.path} (recursive)`, `Deleted ${selectedItem.name}`);
        else removeFile(repoPath, selectedItem.path, `fix!(repo): deleted ${selectedItem.name}`, `Deleted ${selectedItem.name}`);
        setSelectedItem(null);
    };

    const handlePaste = () => {
        if (!clipboard || !repoPath) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const source = clipboard.item;
        const dest = join(currentPath, source.name);
        if (dest === source.path || (source.type === 'dir' && dest.startsWith(source.path + '/'))) {
            showToast("Can't paste a folder into itself", 'error');
            return;
        }
        const isDir = source.type === 'dir';
        if (clipboard.action === 'move') {
            const msg = `fix!(repo): moved ${source.path} to ${dest}`;
            if (isDir) moveDir(repoPath, source.path, dest, msg, `Moved ${source.name}`);
            else moveFile(repoPath, source.path, dest, msg, `Moved ${source.name}`);
        } else {
            copyPath(repoPath, source.path, dest, isDir, `add!(repo): copied ${source.path} to ${dest}`, `Copied ${source.name}`);
        }
        setClipboard(null);
    };

    const handleCreateFile = async (name: string) => {
        if (!repoPath || !name) return;
        setIsNewFileVisible(false);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const isGitKeep = name.toLowerCase().endsWith('.gitkeep');
        const base = name.split('/').pop() ?? name;
        const fullName = isGitKeep || base.includes('.') ? name : `${name}.md`;
        const path = join(currentPath, fullName);
        await putText(repoPath, path, '', `add!(repo): created ${fullName}`, isGitKeep ? 'Folder created' : `Created ${fullName}`);
        if (!isGitKeep) router.push(`/editor/${encodeURIComponent(path)}?repo=${encodeURIComponent(repoPath)}`);
    };

    const handlePickFile = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
            if (!result.canceled && result.assets && result.assets.length > 0) {
                const asset = result.assets[0];
                setLastPickedUri(asset.uri);
                const parts = asset.name.split('.');
                const ext = parts.pop() || '';
                setPickedAssetExtension(ext);
                setPickedAssetSize(asset.size);
                setIsUploadNameVisible(true);
            }
        } catch (e) {
            showToast('Pick failed', 'error');
        }
    };

    const confirmUpload = (name: string) => {
        if (!lastPickedUri || !name || !repoPath) return;
        setIsUploadNameVisible(false);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const finalName = name.endsWith(`.${pickedAssetExtension}`) ? name : `${name}.${pickedAssetExtension}`;
        try {
            putFile(repoPath, join(currentPath, finalName), lastPickedUri, `add!(assets): uploaded ${finalName}`, `Uploaded ${finalName}`);
        } catch (e: any) {
            showToast(`Couldn't add file: ${e.message}`, 'error');
        }
        setLastPickedUri(null);
    };

    const renderItem = ({ item }: { item: any }) => (
        <FileItem
            item={item}
            onMenuPress={(e) => {
                // Only the menu re-renders on open: instant.
                Haptics.selectionAsync();
                menuRef.current?.open({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }, item);
            }}
            onPress={() => {
                if (item.type === 'dir') {
                    Haptics.selectionAsync();
                    setCurrentPath(item.path);
                    return;
                }
                // Any text file opens in the editor (markdown gets preview/assets, the rest plain text).
                const kind = classifyFile(item.name);
                if (isEditable(kind)) router.push(`/editor/${encodeURIComponent(item.path)}?repo=${encodeURIComponent(repoPath || '')}`);
                else showToast(notEditableMessage(kind, item.name), 'info');
            }}
        />
    );

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title={currentPath ? currentPath.split('/').pop()! : (repoPath?.split('/')[1] ?? 'Files')}
                subtitle={currentPath.includes('/') ? frontTruncate(`/${currentPath}`, 42) : undefined}
                onBack={handleBack}
                actions={[{ icon: 'refresh', label: 'Refresh', onPress: () => fetchItems(true) }]}
            />

            <SearchField value={searchQuery} onChangeText={setSearchQuery} placeholder="Search files" />

            <FlatList
                data={filteredItems}
                keyExtractor={(item) => item.path}
                renderItem={renderItem}
                contentContainerStyle={{ paddingBottom: 100 }}
                refreshControl={
                    <RefreshControl
                        refreshing={isRefreshing}
                        onRefresh={() => fetchItems(true)}
                        colors={[theme.colors.primary]}
                        progressBackgroundColor={theme.colors.surfaceVariant}
                    />
                }
                ListEmptyComponent={
                    isLoading ? (
                        <View style={{ flex: 1, paddingVertical: 8 }}>
                            <RowSkeleton count={9} withMeta={false} inset={16} />
                        </View>
                    ) : (
                        <View style={{ flex: 1, paddingTop: 100, alignItems: 'center' }}><Text variant="bodyLarge" style={{ opacity: 0.5 }}>This directory is empty</Text></View>
                    )
                }
            />

            {clipboard ? (
                <View style={[styles.clipboardBar, { bottom: 16 + insets.bottom }]}>
                    <FAB size="small" variant="surface" icon="close" accessibilityLabel="Cancel" onPress={() => setClipboard(null)} />
                    <FAB variant="tertiary" icon="content-paste" label={`Paste ${clipboard.item.name}`} onPress={handlePaste} />
                </View>
            ) : (
                // Expressive FAB menu: one "+" that expands into labelled actions.
                <FAB.Group
                    open={fabOpen}
                    visible
                    variant="primary"
                    icon={fabOpen ? 'close' : 'plus'}
                    onStateChange={({ open }) => { if (open) Haptics.selectionAsync(); setFabOpen(open); }}
                    style={{ paddingBottom: insets.bottom }}
                    fabStyle={{ borderRadius: 20 }}
                    actions={[
                        { icon: 'folder-plus-outline', label: 'New folder', onPress: () => setIsNewDirVisible(true) },
                        { icon: 'file-plus-outline', label: 'New file', onPress: () => setIsNewFileVisible(true) },
                        { icon: 'upload', label: 'Upload', onPress: handlePickFile },
                    ]}
                />
            )}

            <Portal>
                <ItemMenu
                    ref={menuRef}
                    entriesFor={menuEntries}
                    titleFor={(item: any) => item?.name}
                    onSelect={(key: string, item: any) => {
                        setSelectedItem(item);
                        if (key === 'copy') { setClipboard({ item, action: 'copy' }); showToast(`${item.name} copied: open a folder and paste`, 'info'); }
                        else if (key === 'move') { setClipboard({ item, action: 'move' }); showToast(`Moving ${item.name}: open a folder and paste`, 'info'); }
                        else if (key === 'rename') setIsRenameVisible(true);
                        else setIsDeleteVisible(true);
                    }}
                />

                <RenameDialog
                    visible={isRenameVisible}
                    onDismiss={() => setIsRenameVisible(false)}
                    onRename={handleRename}
                    initialValue={selectedItem?.name || ''}
                />

                <ConfirmDialog
                    visible={isDeleteVisible}
                    destructive
                    holdToConfirm={selectedItem?.type === 'dir'}
                    title={selectedItem?.type === 'dir' ? 'Delete folder?' : 'Delete file?'}
                    message={
                        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                            <Em>{selectedItem?.name}</Em>{selectedItem?.type === 'dir' ? ' and everything inside it will be deleted.' : ' will be deleted.'}
                        </Text>
                    }
                    confirmLabel="Delete"
                    onDismiss={() => setIsDeleteVisible(false)}
                    onConfirm={handleDelete}
                />

                <NewMarkdownDialog
                    visible={isNewFileVisible}
                    onDismiss={() => setIsNewFileVisible(false)}
                    onCreate={handleCreateFile}
                />

                <RenameDialog
                    visible={isNewDirVisible}
                    onDismiss={() => setIsNewDirVisible(false)}
                    initialValue=""
                    onRename={async (name) => {
                        // Create dir by creating a .gitkeep inside
                        await handleCreateFile(`${name}/.gitkeep`);
                        setIsNewDirVisible(false);
                    }}
                    title="New Directory"
                    label="Directory Name"
                />

                <ImageNameDialog
                    visible={isUploadNameVisible}
                    onDismiss={() => setIsUploadNameVisible(false)}
                    onConfirm={confirmUpload}
                    initialValue=""
                    extension={pickedAssetExtension}
                    size={pickedAssetSize}
                />
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    clipboardBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12 },
    container: { flex: 1 },
    itemCard: { paddingVertical: 12, paddingHorizontal: 16 },
    itemHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    fabContainer: { position: 'absolute', right: 16, bottom: 16, gap: 12, alignItems: 'center' },
    fab: {},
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
});
