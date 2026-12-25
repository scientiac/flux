import { FlashList } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, type GestureResponderEvent, Linking, RefreshControl, StyleSheet, View } from 'react-native';
import { Avatar, Button, Dialog, FAB, Portal, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmDialog, { Em } from '../../../components/ConfirmDialog';
import ExpressiveFab from '../../../components/expressive/ExpressiveFab';
import Field from '../../../components/Field';
import ItemMenu, { type ItemMenuHandle, type MenuEntry } from '../../../components/ItemMenu';
import PostCard, { FolderChip } from '../../../components/PostCard';
import SearchField from '../../../components/SearchField';
import { CardGridSkeleton } from '../../../components/Skeleton';
import TopBar from '../../../components/TopBar';
import { useAppContext } from '../../../context/AppContext';
import { useAppNavigation } from '../../../hooks/use-app-navigation';
import { classifyFile, isEditable, notEditableMessage } from '../../../lib/file-types';
import { previewOf } from '../../../lib/post-preview';
import type { NativeExecResult } from '../../../modules/sftp-client/src';
import {
  deleteEntry,
  execCommand,
  getLastActiveDir,
  listDir,
  makeDir,
  peekCachedFile,
  renamePath,
  setLastActiveDir,
  trustHostKey,
} from '../client';
import { QuickCommandDialog, TerminalOutputDrawer } from '../components/QuickCommandSheet';
import { SftpPathBar } from '../components/SftpPathBar';
import { displayRelativePath, joinRemotePath, normalizeAbsolute, parentRemotePath } from '../path';
import { gemtextSnippet } from '../preview';
import { redactSecrets } from '../redact';
import { getSftpAccount, loadSftpAccounts, touchSftpAccount } from '../store';
import {
  HostKeyMismatchError,
  HostKeyUntrustedError,
  type HostFingerprint,
  type SftpAccount,
  type SftpEntry,
} from '../types';
import { HostKeyMismatchDialog, HostKeyTrustDialog } from './HostKeyDialogs';

const formatFileSize = (bytes: number) => {
  if (!bytes || bytes <= 0) return 'Empty file';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatRelativeDate = (ms: number) => {
  if (!ms) return undefined;
  const diff = Math.floor((Date.now() - ms) / 1000);
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

function NameDialog({
  visible,
  title,
  label,
  initialValue,
  confirmLabel,
  placeholder,
  onDismiss,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  label: string;
  initialValue: string;
  confirmLabel: string;
  placeholder?: string;
  onDismiss: () => void;
  onConfirm: (val: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [prevOpen, setPrevOpen] = useState(visible);
  if (visible && !prevOpen) {
    setPrevOpen(true);
    setValue(initialValue);
  } else if (!visible && prevOpen) {
    setPrevOpen(false);
  }

  return (
    <Dialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: 28 }}>
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Content>
        <Field
          label={label}
          placeholder={placeholder}
          value={value}
          onChangeText={setValue}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>Cancel</Button>
        <Button mode="contained" disabled={!value.trim()} onPress={() => onConfirm(value.trim())} style={{ borderRadius: 20 }}>
          {confirmLabel}
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

export default function SftpBrowserScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, dir } = useLocalSearchParams<{ id?: string; dir?: string }>();
  const accountId = id ? String(id) : '';
  const initialDirParam = typeof dir === 'string' && dir ? dir : '';
  const { showToast, updateConfig } = useAppContext();
  const { backToSites } = useAppNavigation();

  const [account, setAccount] = useState<SftpAccount | null>(null);
  const [basePath, setBasePath] = useState<string>('');
  const [currentPath, setCurrentPath] = useState<string>('');
  const [entries, setEntries] = useState<SftpEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [trustProbe, setTrustProbe] = useState<Omit<HostFingerprint, 'pinnedAt'> | null>(null);
  const [mismatch, setMismatch] = useState<HostKeyMismatchError | null>(null);

  const [newFileVisible, setNewFileVisible] = useState(false);
  const [newDirVisible, setNewDirVisible] = useState(false);
  const [renameTarget, setRenameTarget] = useState<SftpEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SftpEntry | null>(null);

  const [cmdVisible, setCmdVisible] = useState(false);
  const [cmdRunning, setCmdRunning] = useState(false);
  const [cmdResult, setCmdResult] = useState<NativeExecResult | null>(null);
  // Output drawer MUST stay collapsed by default and expand only when tapped.
  const [drawerExpanded, setDrawerExpanded] = useState(false);

  // Refs prevent stale closures inside useFocusEffect and AppState listeners so
  // directory context is ALWAYS preserved across editor navigation and reconnects.
  const basePathRef = useRef('');
  const currentPathRef = useRef('');
  const entriesCountRef = useRef(0);
  const lastDirSeededRef = useRef(false);

  useEffect(() => {
    basePathRef.current = basePath;
  }, [basePath]);
  useEffect(() => {
    currentPathRef.current = currentPath;
  }, [currentPath]);
  useEffect(() => {
    entriesCountRef.current = entries.length;
  }, [entries.length]);

  const menuRef = useRef<ItemMenuHandle<SftpEntry>>(null);
  const menuEntries = useCallback((): MenuEntry[] => [
    { key: 'rename', title: 'Rename', icon: 'cursor-text' },
    { key: 'delete', title: 'Delete', icon: 'delete-outline', destructive: true },
  ], []);

  const loadDirectory = useCallback(
    async (targetPath?: string, refreshing = false) => {
      if (!accountId) return;
      if (refreshing) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorText(null);
      try {
        const res = await listDir(accountId, targetPath);
        basePathRef.current = res.baseDir;
        currentPathRef.current = res.path;
        setLastActiveDir(accountId, res.path);
        setBasePath(res.baseDir);
        setCurrentPath(res.path);
        setEntries(res.entries);
      } catch (e) {
        if (e instanceof HostKeyUntrustedError) {
          setTrustProbe(e.probe);
        } else if (e instanceof HostKeyMismatchError) {
          setMismatch(e);
        } else {
          setErrorText(redactSecrets(e));
        }
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [accountId]
  );

  useEffect(() => {
    (async () => {
      await loadSftpAccounts();
      const acct = getSftpAccount(accountId);
      if (!acct) {
        showToast('SFTP server not found', 'error');
        backToSites();
        return;
      }
      setAccount(acct);
      touchSftpAccount(acct.id, { lastOpenedAt: Date.now() }).catch(() => {});
      updateConfig({ lastOpened: { kind: 'sftp', id: acct.id } });
    })();
  }, [accountId, showToast, backToSites, updateConfig]);

  // Preserve directory context when returning from the editor or cold-launching with ?dir=.
  useFocusEffect(
    useCallback(() => {
      if (!accountId) return;
      if (!lastDirSeededRef.current) {
        lastDirSeededRef.current = true;
        const seeded = initialDirParam || getLastActiveDir(accountId) || currentPathRef.current;
        if (seeded) currentPathRef.current = seeded;
      }
      const target = currentPathRef.current || undefined;
      loadDirectory(target, entriesCountRef.current > 0);
    }, [accountId, initialDirParam, loadDirectory])
  );

  // Silent auto-reconnect back into the exact active directory when returning from background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && accountId && currentPathRef.current) {
        loadDirectory(currentPathRef.current, true);
      }
    });
    return () => sub.remove();
  }, [accountId, loadDirectory]);

  const canGoUp = !!basePath && !!currentPath && currentPath !== basePath;

  const navigateUp = useCallback(() => {
    if (!canGoUp) return false;
    Haptics.selectionAsync();
    const parent = parentRemotePath(currentPath);
    const next = parent.length < basePath.length ? basePath : parent;
    loadDirectory(next);
    return true;
  }, [canGoUp, currentPath, basePath, loadDirectory]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (drawerExpanded) {
        setDrawerExpanded(false);
        return true;
      }
      if (navigateUp()) return true;
      backToSites();
      return true;
    });
    return () => sub.remove();
  }, [drawerExpanded, navigateUp, backToSites]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : entries;
  }, [entries, searchQuery]);

  const folders = useMemo(() => filtered.filter((e) => e.isDir), [filtered]);
  const files = useMemo(() => filtered.filter((e) => !e.isDir), [filtered]);

  const openMenu = useCallback((event: GestureResponderEvent, item: SftpEntry) => {
    Haptics.selectionAsync();
    menuRef.current?.open({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }, item);
  }, []);

  const handleOpenFile = useCallback(
    (item: SftpEntry) => {
      const kind = classifyFile(item.name);
      if (!isEditable(kind)) {
        showToast(notEditableMessage(kind, item.name), 'info');
        return;
      }
      if (currentPathRef.current) setLastActiveDir(accountId, currentPathRef.current);
      router.push(`/editor/${encodeURIComponent(item.path)}?sftp=${encodeURIComponent(accountId)}`);
    },
    [accountId, router, showToast]
  );

  const handleCreateFile = (rawName: string) => {
    setNewFileVisible(false);
    // Keep the exact filename so extensionless/dotfile pubnix files (gophermap, .plan, .project) work directly.
    const fileName = rawName.trim();
    const base = currentPath || basePath || account?.resolvedBaseDir || '';
    if (!base) {
      showToast('Wait for directory to connect before creating a file.', 'info');
      return;
    }
    try {
      const fullPath = joinRemotePath(base, fileName);
      setLastActiveDir(accountId, base);
      router.push(
        `/editor/${encodeURIComponent(fullPath)}?sftp=${encodeURIComponent(accountId)}&new=true&title=${encodeURIComponent(fileName)}`
      );
    } catch (e) {
      showToast(redactSecrets(e), 'error');
    }
  };

  const handleCreateDir = async (name: string) => {
    setNewDirVisible(false);
    if (!currentPath) return;
    try {
      await makeDir(accountId, currentPath, name);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`Created ${name}`, 'success');
      loadDirectory(currentPath, true);
    } catch (e) {
      showToast(redactSecrets(e), 'error');
    }
  };

  const handleJumpToPath = (rawPath: string) => {
    const trimmed = rawPath.trim();
    if (!trimmed) return;
    const base = basePathRef.current || basePath;
    if (!base) return;
    let target: string;
    if (trimmed === '~' || (account?.baseDir && trimmed === account.baseDir)) {
      target = base;
    } else if (trimmed.startsWith('~/')) {
      target = normalizeAbsolute(joinRemotePath(base, trimmed.slice(2)));
    } else if (account?.baseDir && account.baseDir !== '~' && trimmed.startsWith(account.baseDir + '/')) {
      target = normalizeAbsolute(joinRemotePath(base, trimmed.slice(account.baseDir.length + 1)));
    } else if (trimmed.startsWith('/')) {
      target = normalizeAbsolute(trimmed);
    } else {
      target = normalizeAbsolute(joinRemotePath(currentPathRef.current || base, trimmed));
    }
    loadDirectory(target);
  };

  const handleRunCommand = async (command: string) => {
    const targetDir = currentPathRef.current || basePathRef.current || '';
    if (!targetDir) {
      showToast('Wait for directory to connect before running a command.', 'info');
      return;
    }
    setCmdRunning(true);
    try {
      const res = await execCommand(accountId, targetDir, command);
      setCmdResult(res);
      // Always remain collapsed after running; expand only when tapped.
      setDrawerExpanded(false);
      setCmdVisible(false);
      if (!res.timedOut && res.exitCode === 0) {
        Haptics.selectionAsync();
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        const reason = res.timedOut ? 'timed out' : `exit ${res.exitCode}`;
        showToast(`Command failed (${reason}): ${command}`, 'error');
      }
      // Refresh active folder silently in case the command modified files here.
      loadDirectory(targetDir, true);
    } catch (e) {
      const msg = redactSecrets(e);
      if (e instanceof HostKeyUntrustedError) {
        setCmdVisible(false);
        setTrustProbe(e.probe);
      } else if (e instanceof HostKeyMismatchError) {
        setCmdVisible(false);
        setMismatch(e);
      } else {
        setCmdResult({
          command,
          cwd: targetDir,
          exitCode: -1,
          stdout: '',
          stderr: msg,
          timedOut: false,
          durationMs: 0,
        });
        setDrawerExpanded(false);
        setCmdVisible(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        showToast(`Command failed: ${msg}`, 'error');
      }
    } finally {
      setCmdRunning(false);
    }
  };

  const handleRename = async (newName: string) => {
    const target = renameTarget;
    setRenameTarget(null);
    if (!target || newName === target.name) return;
    try {
      await renamePath(accountId, target.path, newName);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`Renamed to ${newName}`, 'success');
      loadDirectory(currentPathRef.current || currentPath, true);
    } catch (e) {
      showToast(redactSecrets(e), 'error');
    }
  };

  const handleDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    try {
      await deleteEntry(accountId, target.path, target.isDir);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      showToast(`Deleted ${target.name}`, 'success');
      loadDirectory(currentPathRef.current || currentPath, true);
    } catch (e) {
      showToast(redactSecrets(e), 'error');
    }
  };

  const renderCard = ({ item }: { item: SftpEntry }) => {
    const kind = classifyFile(item.name);
    const cached = peekCachedFile(accountId, item.path);
    const sizeLabel = formatFileSize(item.size);
    const gmiPreview = cached !== null && kind === 'gemtext' ? gemtextSnippet(cached) : null;
    const preview =
      cached !== null
        ? kind === 'gemtext'
          ? { title: gmiPreview?.title, text: gmiPreview?.text ?? '' }
          : kind === 'markdown'
            ? previewOf(`${item.path}:${item.modifiedAt}`, cached)
            : { text: cached.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().slice(0, 260) }
        : {
            text:
              kind === 'gemtext'
                ? `Gemtext · ${sizeLabel}`
                : kind === 'markdown'
                  ? `Markdown · ${sizeLabel}`
                  : sizeLabel,
          };
    const monoPreview = cached !== null && (kind === 'text' || !!gmiPreview?.mono);

    return (
      <PostCard
        label={item.name}
        preview={preview}
        mono={monoPreview}
        icon={kind === 'gemtext' ? 'zodiac-gemini' : kind === 'markdown' ? 'file-document-outline' : 'file-outline'}
        meta={formatRelativeDate(item.modifiedAt)}
        onPress={() => handleOpenFile(item)}
        onMenu={(e) => openMenu(e, item)}
      />
    );
  };

  const relSub = basePath && currentPath ? displayRelativePath(currentPath, basePath) : '';
  const cwdDisplay = relSub ? `${account?.baseDir || '~'}/${relSub}` : (account?.baseDir || '~');

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <TopBar
        large
        title={account?.label || 'SFTP'}
        subtitle={cwdDisplay}
        actions={[
          { icon: 'swap-horizontal', label: 'Switch site', onPress: backToSites },
          { icon: 'folder-plus-outline', label: 'New folder', onPress: () => setNewDirVisible(true) },
          {
            icon: 'cog-outline',
            label: 'Settings',
            onPress: () => router.push(`/sftp-setup?id=${encodeURIComponent(accountId)}`),
          },
        ]}
      />

      <SftpPathBar
        baseLabel={account?.baseDir || '~'}
        basePath={basePath}
        currentPath={currentPath}
        onNavigate={(target) => loadDirectory(target)}
        onJumpPath={handleJumpToPath}
      />

      <SearchField value={searchQuery} onChangeText={setSearchQuery} placeholder="Search files" />

      {errorText && entries.length === 0 ? (
        <View style={styles.emptyState}>
          <Avatar.Icon
            size={64}
            icon="server-network-off"
            style={{ backgroundColor: 'transparent' }}
            color={theme.colors.error}
          />
          <Text variant="titleMedium" style={{ fontWeight: '700', marginTop: 12, textAlign: 'center' }}>
            Couldn&apos;t connect
          </Text>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginTop: 8 }}>
            {errorText}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
            <Button mode="contained" icon="refresh" onPress={() => loadDirectory(currentPathRef.current || undefined)}>
              Retry
            </Button>
            <Button mode="outlined" icon="cog-outline" onPress={() => router.push(`/sftp-setup?id=${encodeURIComponent(accountId)}`)}>
              Settings
            </Button>
          </View>
        </View>
      ) : (
        <FlashList
          masonry
          numColumns={2}
          data={files}
          keyExtractor={(item) => item.path}
          renderItem={renderCard}
          contentContainerStyle={styles.cardGrid}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadDirectory(currentPathRef.current || undefined, true)}
              colors={[theme.colors.primary]}
              progressBackgroundColor={theme.colors.surface}
            />
          }
          ListHeaderComponent={
            canGoUp || folders.length ? (
              <View style={styles.folderRow}>
                {canGoUp ? (
                  <FolderChip
                    name=".."
                    onPress={navigateUp}
                    onMenu={() => navigateUp()}
                  />
                ) : null}
                {folders.map((d) => (
                  <FolderChip
                    key={d.path}
                    name={d.name}
                    onPress={() => {
                      Haptics.selectionAsync();
                      loadDirectory(d.path);
                    }}
                    onMenu={(e) => openMenu(e, d)}
                  />
                ))}
              </View>
            ) : null
          }
          ListEmptyComponent={
            isLoading ? (
              <CardGridSkeleton />
            ) : folders.length === 0 && !canGoUp ? (
              <View style={styles.emptyState}>
                <Avatar.Icon
                  size={64}
                  icon="folder-open-outline"
                  style={{ backgroundColor: 'transparent' }}
                  color={theme.colors.outline}
                />
                <Text variant="bodyLarge" style={{ color: theme.colors.outline, marginTop: 12 }}>
                  This directory is empty.
                </Text>
              </View>
            ) : null
          }
        />
      )}

      {/* Expandable terminal output drawer (collapsed by default, expands only when tapped). */}
      <TerminalOutputDrawer
        result={cmdResult}
        expanded={drawerExpanded}
        onToggle={() => setDrawerExpanded((v) => !v)}
        onClear={() => {
          setDrawerExpanded(false);
          setCmdResult(null);
        }}
        bottomInset={insets.bottom}
      />

      {/* Quick Command FAB sits directly to the left of the open-link FAB, above New File. */}
      {!drawerExpanded ? (
        <View style={[styles.fabContainer, { bottom: 16 + insets.bottom }]}>
          {canGoUp && (
            <FAB size="small" variant="surface" icon="arrow-up" accessibilityLabel="Up one folder" onPress={navigateUp} />
          )}
          <View style={styles.fabRow}>
            <FAB
              variant="secondary"
              icon="console"
              accessibilityLabel="Quick command"
              loading={cmdRunning}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setCmdVisible(true);
              }}
            />
            {account?.capsuleUrl ? (
              <FAB
                variant="tertiary"
                icon="open-in-new"
                accessibilityLabel="Open site"
                onPress={() => Linking.openURL(account.capsuleUrl!).catch(() => {})}
              />
            ) : null}
          </View>
          <ExpressiveFab icon="plus" label="New File" onPress={() => setNewFileVisible(true)} />
        </View>
      ) : null}

      <Portal>
        <ItemMenu
          ref={menuRef}
          entriesFor={menuEntries}
          titleFor={(item: SftpEntry) => item.name}
          onSelect={(key, item) => {
            if (key === 'rename') setRenameTarget(item);
            else setDeleteTarget(item);
          }}
        />
        <NameDialog
          visible={newFileVisible}
          title="New File"
          label="Filename"
          placeholder="index.gmi, gophermap, .plan, notes.md"
          initialValue=""
          confirmLabel="Create"
          onDismiss={() => setNewFileVisible(false)}
          onConfirm={handleCreateFile}
        />
        <NameDialog
          visible={newDirVisible}
          title="New Folder"
          label="Folder name"
          placeholder="public_gopher"
          initialValue=""
          confirmLabel="Create"
          onDismiss={() => setNewDirVisible(false)}
          onConfirm={handleCreateDir}
        />
        <NameDialog
          visible={!!renameTarget}
          title={renameTarget?.isDir ? 'Rename Folder' : 'Rename File'}
          label="New name"
          initialValue={renameTarget?.name ?? ''}
          confirmLabel="Rename"
          onDismiss={() => setRenameTarget(null)}
          onConfirm={handleRename}
        />
        <QuickCommandDialog
          visible={cmdVisible}
          accountId={accountId}
          cwdDisplay={cwdDisplay}
          isRunning={cmdRunning}
          onDismiss={() => setCmdVisible(false)}
          onRun={handleRunCommand}
        />
        <ConfirmDialog
          visible={!!deleteTarget}
          destructive
          holdToConfirm={!!deleteTarget?.isDir}
          title={deleteTarget?.isDir ? 'Delete folder?' : 'Delete file?'}
          message={
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              <Em>{deleteTarget?.name}</Em>
              {deleteTarget?.isDir ? ' and everything inside it will be deleted from the server.' : ' will be deleted from the server.'}
            </Text>
          }
          confirmLabel="Delete"
          onDismiss={() => setDeleteTarget(null)}
          onConfirm={handleDelete}
        />
        <HostKeyTrustDialog
          probe={trustProbe}
          onDismiss={() => setTrustProbe(null)}
          onTrust={async () => {
            const p = trustProbe;
            setTrustProbe(null);
            if (!p) return;
            await trustHostKey(p.host, p.port, p.fingerprint, p.keyType);
            loadDirectory(currentPathRef.current || undefined);
          }}
        />
        <HostKeyMismatchDialog
          visible={!!mismatch}
          host={mismatch?.host ?? account?.host ?? ''}
          port={mismatch?.port ?? account?.port ?? 22}
          expectedFingerprint={mismatch?.expectedFingerprint ?? ''}
          actualFingerprint={mismatch?.actualFingerprint ?? ''}
          hostKeyType={mismatch?.hostKeyType ?? ''}
          onDismiss={() => setMismatch(null)}
          onReplace={async () => {
            const m = mismatch;
            setMismatch(null);
            if (!m) return;
            await trustHostKey(m.host, m.port, m.actualFingerprint, m.hostKeyType);
            loadDirectory(currentPathRef.current || undefined);
          }}
        />
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  cardGrid: { paddingHorizontal: 11, paddingTop: 0, paddingBottom: 140 },
  folderRow: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: 4, paddingBottom: 4 },
  emptyState: { flex: 1, padding: 48, alignItems: 'center', justifyContent: 'center' },
  fabContainer: { position: 'absolute', right: 16, alignItems: 'flex-end', gap: 12 },
  fabRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
