import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Portal, Switch, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmDialog from '../../../components/ConfirmDialog';
import Field from '../../../components/Field';
import TabSwitcher from '../../../components/TabSwitcher';
import TopBar from '../../../components/TopBar';
import { Shape, Space } from '../../../constants/theme';
import { useAppContext } from '../../../context/AppContext';
import {
  clearFileCache,
  disconnect,
  ensureConnected,
  generateEd25519KeyPair,
  isSftpNativeAvailable,
  trustHostKey,
} from '../client';
import { MONO } from '../fonts';
import { getPinnedHostKey, removePinnedHostKey } from '../hostKeys';
import { normalizeBaseDir } from '../path';
import { redactSecrets } from '../redact';
import {
  createSftpAccountId,
  getSftpAccount,
  getSftpCredentials,
  loadSftpAccounts,
  removeSftpAccount,
  saveSftpCredentials,
  upsertSftpAccount,
} from '../store';
import {
  HostKeyMismatchError,
  HostKeyUntrustedError,
  type HostFingerprint,
  type SftpAccount,
  type SftpAuthMethod,
} from '../types';
import { HostKeyMismatchDialog, HostKeyTrustDialog } from './HostKeyDialogs';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <Text
        variant="labelLarge"
        style={{ color: theme.colors.primary, fontWeight: '700', letterSpacing: 0.4, marginLeft: 4, marginBottom: 8 }}
      >
        {title.toUpperCase()}
      </Text>
      <View style={[styles.card, { borderColor: theme.colors.outlineVariant }]}>{children}</View>
    </View>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 6, marginLeft: 4 }}>
      {children}
    </Text>
  );
}

export default function SftpSetupScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { showToast } = useAppContext();
  const nativeAvailable = isSftpNativeAvailable();
  const mono = MONO;
  const MASK_LONG = '••••••••••••••••••••••••••••••••';

  const [editingId, setEditingId] = useState<string | null>(id ? String(id) : null);
  const [existing, setExisting] = useState<SftpAccount | null>(null);

  const [label, setLabel] = useState('');
  const [host, setHost] = useState('');
  const [portText, setPortText] = useState('22');
  const [username, setUsername] = useState('');
  const [baseDir, setBaseDir] = useState('~');
  const [capsuleUrl, setCapsuleUrl] = useState('');
  const [authMethod, setAuthMethod] = useState<SftpAuthMethod>('key');
  const [monospaceDefault, setMonospaceDefault] = useState(true);

  const [privateKey, setPrivateKey] = useState('');
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  const [publicKeyFp, setPublicKeyFp] = useState('');
  const [showKeyPasteInput, setShowKeyPasteInput] = useState(false);
  const [justGeneratedKey, setJustGeneratedKey] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [password, setPassword] = useState('');
  const [hasStoredPassword, setHasStoredPassword] = useState(false);

  const [pinnedHostKey, setPinnedHostKey] = useState<HostFingerprint | null>(null);
  const [trustProbe, setTrustProbe] = useState<Omit<HostFingerprint, 'pinnedAt'> | null>(null);
  const [mismatch, setMismatch] = useState<HostKeyMismatchError | null>(null);
  const [pendingAction, setPendingAction] = useState<'test' | 'save' | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [removeVisible, setRemoveVisible] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      await loadSftpAccounts();
      if (!editingId) return;
      const acct = getSftpAccount(editingId);
      if (!acct || !active) return;
      setExisting(acct);
      setLabel(acct.label);
      setHost(acct.host);
      setPortText(String(acct.port));
      setUsername(acct.username);
      setBaseDir(acct.baseDir);
      setCapsuleUrl(acct.capsuleUrl ?? '');
      setAuthMethod(acct.authMethod);
      setMonospaceDefault(acct.monospaceDefault ?? true);
      setPublicKey(acct.publicKey ?? '');
      setPublicKeyFp(acct.publicKeyFingerprint ?? '');

      const [creds, pinned] = await Promise.all([
        getSftpCredentials(acct.id),
        getPinnedHostKey(acct.host, acct.port),
      ]);
      if (!active) return;
      setHasStoredKey(!!creds.privateKey);
      setHasStoredPassword(!!creds.password);
      setPinnedHostKey(pinned);
    })();
    return () => {
      active = false;
    };
  }, [editingId]);

  const parsedPort = () => {
    const n = parseInt(portText.trim(), 10);
    return Number.isFinite(n) && n >= 1 && n <= 65535 ? n : 22;
  };

  const buildDraftAccount = useCallback((): SftpAccount => {
    const cleanHost = host.trim();
    const cleanUser = username.trim();
    return {
      id: editingId ?? createSftpAccountId(),
      label: label.trim() || `${cleanUser}@${cleanHost}`,
      host: cleanHost,
      port: parsedPort(),
      username: cleanUser,
      baseDir: normalizeBaseDir(baseDir || '~'),
      authMethod,
      publicKey: publicKey.trim() || undefined,
      publicKeyFingerprint: publicKeyFp.trim() || undefined,
      capsuleUrl: capsuleUrl.trim() || undefined,
      monospaceDefault,
      resolvedBaseDir: existing?.host === cleanHost && existing?.baseDir === normalizeBaseDir(baseDir || '~')
        ? existing.resolvedBaseDir
        : undefined,
      createdAt: existing?.createdAt ?? Date.now(),
      lastOpenedAt: existing?.lastOpenedAt,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, label, host, portText, username, baseDir, authMethod, publicKey, publicKeyFp, capsuleUrl, monospaceDefault, existing]);

  const handleGenerateKey = async () => {
    if (!nativeAvailable) {
      showToast('Key generation requires the native Android module.', 'error');
      return;
    }
    setIsGenerating(true);
    try {
      const comment = username.trim() && host.trim() ? `${username.trim()}@flux` : 'flux@android';
      const generated = await generateEd25519KeyPair(comment);
      setAuthMethod('key');
      setPrivateKey(generated.privateKeyOpenSsh);
      setPublicKey(generated.publicKeyOpenSsh);
      setPublicKeyFp(generated.fingerprint);
      setPassphrase('');
      setHasStoredKey(true);
      setJustGeneratedKey(true);
      setShowKeyPasteInput(false);
      await Clipboard.setStringAsync(generated.publicKeyOpenSsh);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('Ed25519 key generated. Public key copied!', 'success');
    } catch (e) {
      showToast(redactSecrets(e), 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyPublicKey = async () => {
    if (!publicKey) return;
    await Clipboard.setStringAsync(publicKey);
    Haptics.selectionAsync();
    showToast('Public key copied', 'success');
  };

  const handleImportKeyFile = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.length) return;
      const file = new File(picked.assets[0].uri);
      const text = await file.text();
      if (!text.includes('PRIVATE KEY')) {
        showToast('Selected file does not look like an SSH private key.', 'error');
        return;
      }
      setPrivateKey(text.trim());
      setAuthMethod('key');
      setPublicKey('');
      setPublicKeyFp('');
      setJustGeneratedKey(false);
      setShowKeyPasteInput(false);
      showToast('Key imported and masked (saved to SecureStore on Save).', 'info');
    } catch (e) {
      showToast(redactSecrets(e), 'error');
    }
  };

  const validateFields = () => {
    if (!host.trim()) {
      showToast('Enter a hostname (e.g. sdf.org).', 'error');
      return false;
    }
    if (!username.trim()) {
      showToast('Enter your SSH username.', 'error');
      return false;
    }
    try {
      normalizeBaseDir(baseDir || '~');
    } catch (e) {
      showToast(redactSecrets(e), 'error');
      return false;
    }
    const p = parseInt(portText.trim(), 10);
    if (!Number.isFinite(p) || p < 1 || p > 65535) {
      showToast('Port must be between 1 and 65535.', 'error');
      return false;
    }
    return true;
  };

  const persistAccountAndSecrets = async (acct: SftpAccount) => {
    await upsertSftpAccount(acct);
    setEditingId(acct.id);
    setExisting(acct);
    if (authMethod === 'key') {
      await saveSftpCredentials(acct.id, {
        ...(privateKey.trim() ? { privateKey: privateKey.trim() } : {}),
        ...(passphrase ? { passphrase } : {}),
        password: '',
      });
      if (privateKey.trim()) setHasStoredKey(true);
      setPrivateKey('');
      setPassphrase('');
      setJustGeneratedKey(false);
      setShowKeyPasteInput(false);
    } else {
      await saveSftpCredentials(acct.id, {
        ...(password ? { password } : {}),
        privateKey: '',
        passphrase: '',
      });
      if (password) setHasStoredPassword(true);
      setPassword('');
    }
  };

  const runSave = async (skipTest = false) => {
    if (!validateFields()) return;
    if (authMethod === 'key' && !privateKey.trim() && !hasStoredKey) {
      showToast('Generate or import an SSH private key first.', 'error');
      return;
    }
    if (authMethod === 'password' && !password && !hasStoredPassword) {
      showToast('Enter a password first.', 'error');
      return;
    }

    const acct = buildDraftAccount();
    setIsSaving(true);
    try {
      if (!skipTest && nativeAvailable) {
        const storedCreds = existing ? await getSftpCredentials(existing.id) : {};
        const effectiveCreds =
          authMethod === 'key'
            ? {
                privateKey: privateKey.trim() || storedCreds.privateKey,
                passphrase: passphrase || storedCreds.passphrase,
              }
            : { password: password || storedCreds.password };
        const conn = await ensureConnected(acct, effectiveCreds);
        acct.resolvedBaseDir = conn.resolvedBaseDir;
        const pinned = await getPinnedHostKey(acct.host, acct.port);
        setPinnedHostKey(pinned);
      }
      await persistAccountAndSecrets(acct);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('Server saved', 'success');
      if (!existing) {
        router.replace(`/sftp?id=${encodeURIComponent(acct.id)}`);
      } else if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/');
      }
    } catch (e) {
      if (e instanceof HostKeyUntrustedError) {
        setPendingAction('save');
        setTrustProbe(e.probe);
      } else if (e instanceof HostKeyMismatchError) {
        setPendingAction('save');
        setMismatch(e);
      } else {
        showToast(redactSecrets(e, [privateKey, passphrase, password]), 'error');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const runTest = async () => {
    if (!validateFields()) return;
    if (!nativeAvailable) {
      showToast('Testing requires the native Android module (not Expo Go).', 'error');
      return;
    }
    const acct = buildDraftAccount();
    setIsTesting(true);
    try {
      const storedCreds = existing ? await getSftpCredentials(existing.id) : {};
      const effectiveCreds =
        authMethod === 'key'
          ? {
              privateKey: privateKey.trim() || storedCreds.privateKey,
              passphrase: passphrase || storedCreds.passphrase,
            }
          : { password: password || storedCreds.password };
      const conn = await ensureConnected(acct, effectiveCreds);
      const pinned = await getPinnedHostKey(acct.host, acct.port);
      setPinnedHostKey(pinned);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`Connected! Base dir: ${conn.resolvedBaseDir}`, 'success');
    } catch (e) {
      if (e instanceof HostKeyUntrustedError) {
        setPendingAction('test');
        setTrustProbe(e.probe);
      } else if (e instanceof HostKeyMismatchError) {
        setPendingAction('test');
        setMismatch(e);
      } else {
        showToast(redactSecrets(e, [privateKey, passphrase, password]), 'error');
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleTrustAndContinue = async () => {
    const probe = trustProbe;
    const action = pendingAction;
    setTrustProbe(null);
    setPendingAction(null);
    if (!probe) return;
    await trustHostKey(probe.host, probe.port, probe.fingerprint, probe.keyType);
    setPinnedHostKey({ ...probe, pinnedAt: Date.now() });
    if (action === 'save') runSave(false);
    else if (action === 'test') runTest();
  };

  const handleReplaceHostKey = async () => {
    const m = mismatch;
    const action = pendingAction;
    setMismatch(null);
    setPendingAction(null);
    if (!m) return;
    await trustHostKey(m.host, m.port, m.actualFingerprint, m.hostKeyType);
    setPinnedHostKey({
      host: m.host,
      port: m.port,
      fingerprint: m.actualFingerprint,
      keyType: m.hostKeyType,
      pinnedAt: Date.now(),
    });
    if (action === 'save') runSave(false);
    else if (action === 'test') runTest();
  };

  const handleResetFingerprint = async () => {
    if (!host.trim()) return;
    await removePinnedHostKey(host.trim(), parsedPort());
    if (editingId) await disconnect(editingId);
    setPinnedHostKey(null);
    showToast('Pinned host key cleared. You will be prompted to verify on next connect.', 'info');
  };

  const handleRemoveServer = async () => {
    setRemoveVisible(false);
    if (!editingId) return;
    await disconnect(editingId);
    clearFileCache(editingId);
    if (existing) await removePinnedHostKey(existing.host, existing.port);
    await removeSftpAccount(editingId);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    showToast('Server removed', 'success');
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/');
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <TopBar
        title={existing ? 'Settings' : 'Add SFTP server'}
        subtitle="Pubnix / SSH server"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        actions={[
          ...(existing
            ? [{ icon: 'delete-outline', label: 'Remove server', tone: 'danger' as const, onPress: () => setRemoveVisible(true) }]
            : []),
          {
            icon: 'content-save-outline',
            label: 'Save server',
            text: 'Save',
            tone: 'filled' as const,
            onPress: () => runSave(!nativeAvailable),
            loading: isSaving,
            disabled: isSaving || !host.trim() || !username.trim(),
          },
        ]}
      />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 48 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
        {!nativeAvailable && (
          <View style={[styles.banner, { backgroundColor: theme.colors.tertiaryContainer }]}>
            <MaterialCommunityIcons name="information-outline" size={20} color={theme.colors.onTertiaryContainer} />
            <Text variant="bodySmall" style={{ flex: 1, color: theme.colors.onTertiaryContainer, lineHeight: 18 }}>
              Running without the native SFTP module (e.g. Expo Go). You can save settings here, and connecting works once built as a dev client or release APK.
            </Text>
          </View>
        )}

        <Section title="Server">
          <View>
            <Field
              surface="screen"
              label="Display name (optional)"
              value={label}
              onChangeText={setLabel}
              placeholder="my-pubnix"
              left={<Field.Icon icon="server-outline" />}
            />
            <Hint>Shown on the Flux sites list.</Hint>
          </View>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Field
                surface="screen"
                label="Host"
                value={host}
                onChangeText={setHost}
                placeholder="sdf.org"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                left={<Field.Icon icon="web" />}
              />
            </View>
            <View style={{ width: 92 }}>
              <Field
                surface="screen"
                label="Port"
                value={portText}
                onChangeText={setPortText}
                keyboardType="number-pad"
                maxLength={5}
              />
            </View>
          </View>
          <Field
            surface="screen"
            label="Username"
            value={username}
            onChangeText={setUsername}
            placeholder="alice"
            autoCapitalize="none"
            autoCorrect={false}
            left={<Field.Icon icon="account-outline" />}
          />
          <View>
            <Field
              surface="screen"
              label="Base directory"
              value={baseDir}
              onChangeText={setBaseDir}
              placeholder="~"
              autoCapitalize="none"
              autoCorrect={false}
              left={<Field.Icon icon="folder-outline" />}
            />
            <Hint>Default ~ gives access to public_gemini, public_gopher, public_spartan, .plan, and everything else in your home directory. Use / to start from root if needed.</Hint>
          </View>
          <Field
            surface="screen"
            label="Site URL (optional)"
            value={capsuleUrl}
            onChangeText={setCapsuleUrl}
            placeholder="https://, gemini://, gopher://, spartan://..."
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            left={<Field.Icon icon="link-variant" />}
          />
        </Section>

        <Section title="Authentication">
          <TabSwitcher
            value={authMethod}
            onChange={(val) => setAuthMethod(val as SftpAuthMethod)}
            buttons={[
              { value: 'key', label: 'SSH Key', icon: 'key-outline' },
              { value: 'password', label: 'Password', icon: 'lock-outline' },
            ]}
          />

          {authMethod === 'key' ? (
            <View style={{ gap: 12 }}>
              <View style={styles.keyActions}>
                <Button
                  mode="contained-tonal"
                  icon="key-plus"
                  onPress={handleGenerateKey}
                  loading={isGenerating}
                  disabled={isGenerating}
                  style={{ flex: 1, borderRadius: Shape.full }}
                >
                  Generate Ed25519
                </Button>
                <Button
                  mode="outlined"
                  icon="file-key-outline"
                  onPress={handleImportKeyFile}
                  style={{ borderRadius: Shape.full }}
                >
                  Import
                </Button>
              </View>

              {hasStoredKey || privateKey.trim() ? (
                <View style={[styles.pubBox, { backgroundColor: theme.colors.secondaryContainer }]}>
                  <View style={styles.pubHeader}>
                    <View style={styles.maskedLabelRow}>
                      <MaterialCommunityIcons name="shield-key-outline" size={16} color={theme.colors.onSecondaryContainer} />
                      <Text variant="labelSmall" style={{ color: theme.colors.onSecondaryContainer, fontWeight: '700' }}>
                        {privateKey.trim() ? 'KEY READY (MASKED)' : 'KEY STORED (MASKED)'}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      {justGeneratedKey && publicKey ? (
                        <Button compact icon="content-copy" onPress={handleCopyPublicKey}>
                          Copy pub
                        </Button>
                      ) : null}
                      <Button compact onPress={() => { setShowKeyPasteInput(v => !v); }}>
                        {showKeyPasteInput ? 'Hide' : 'Replace'}
                      </Button>
                    </View>
                  </View>
                  <Text
                    style={[styles.pubText, styles.maskedDots, { fontFamily: mono, color: theme.colors.onSecondaryContainer }]}
                    accessibilityLabel="SSH key hidden for security"
                  >
                    {MASK_LONG}
                  </Text>
                  <Text variant="labelSmall" style={{ color: theme.colors.onSecondaryContainer, opacity: 0.72 }}>
                    {justGeneratedKey
                      ? 'Public key copied to clipboard for ~/.ssh/authorized_keys.'
                      : 'Hidden after setup. Key material never appears in the UI.'}
                  </Text>
                </View>
              ) : null}

              {(!hasStoredKey && !privateKey.trim()) || showKeyPasteInput ? (
                <Field
                  surface="screen"
                  label={hasStoredKey || privateKey.trim() ? 'Paste replacement private key' : 'Private key (OpenSSH / PEM)'}
                  value={showKeyPasteInput ? '' : privateKey}
                  onChangeText={(val) => {
                    setPrivateKey(val);
                    if (val.includes('END ') && val.includes('PRIVATE KEY')) {
                      setJustGeneratedKey(false);
                      setShowKeyPasteInput(false);
                      showToast('Replacement key masked and ready to save.', 'info');
                    }
                  }}
                  multiline
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="Paste private key (masked automatically)"
                  style={{ minHeight: 96 }}
                  contentStyle={{ fontFamily: mono, fontSize: 12, lineHeight: 17, paddingTop: 14 }}
                />
              ) : null}
              <Field
                surface="screen"
                label="Key passphrase (optional)"
                value={passphrase}
                onChangeText={setPassphrase}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                left={<Field.Icon icon="form-textbox-password" />}
              />
              <Hint>Private keys and passphrases are stored exclusively in Android Keystore via expo-secure-store.</Hint>
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              <Field
                surface="screen"
                label={hasStoredPassword ? 'Replace password (stored in SecureStore)' : 'SSH Password'}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                left={<Field.Icon icon="lock-outline" />}
              />
              <Hint>Stored exclusively in expo-secure-store. SSH keys (Ed25519) are recommended whenever possible.</Hint>
            </View>
          )}
        </Section>

        <Section title="Editor & Security">
          <View style={styles.switchRow}>
            <View style={[styles.iconBubble, { backgroundColor: theme.colors.secondaryContainer }]}>
              <MaterialCommunityIcons name="format-font" size={20} color={theme.colors.onSecondaryContainer} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="titleSmall" style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                Monospace by default
              </Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>
                Great for .gmi, gophermap, .plan, spartan, and preformatted files. Toggleable in the editor.
              </Text>
            </View>
            <Switch value={monospaceDefault} onValueChange={setMonospaceDefault} />
          </View>

          {pinnedHostKey ? (
            <View style={[styles.pubBox, { backgroundColor: theme.colors.surfaceVariant }]}>
              <View style={styles.pubHeader}>
                <View style={styles.maskedLabelRow}>
                  <MaterialCommunityIcons name="shield-lock-outline" size={16} color={theme.colors.onSurfaceVariant} />
                  <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, fontWeight: '700' }}>
                    HOST KEY PINNED
                  </Text>
                </View>
                <Button compact textColor={theme.colors.error} onPress={handleResetFingerprint}>
                  Reset
                </Button>
              </View>
              <Text
                style={[styles.pubText, styles.maskedDots, { fontFamily: mono, color: theme.colors.onSurface }]}
                accessibilityLabel="Pinned host key hidden for security"
              >
                {MASK_LONG}
              </Text>
              <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, opacity: 0.75 }}>
                Verified and masked in secure storage.
              </Text>
            </View>
          ) : (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              Host key not pinned yet. You will verify the SHA-256 fingerprint on first connect (strict TOFU).
            </Text>
          )}

          <Button
            mode="outlined"
            icon="lan-connect"
            onPress={runTest}
            loading={isTesting}
            disabled={isTesting || !nativeAvailable}
            style={{ borderRadius: Shape.full }}
          >
            Test connection
          </Button>
        </Section>
      </ScrollView>

      <Portal>
        <HostKeyTrustDialog
          probe={trustProbe}
          onDismiss={() => {
            setTrustProbe(null);
            setPendingAction(null);
          }}
          onTrust={handleTrustAndContinue}
        />
        <HostKeyMismatchDialog
          visible={!!mismatch}
          host={mismatch?.host ?? host}
          port={mismatch?.port ?? parsedPort()}
          expectedFingerprint={mismatch?.expectedFingerprint ?? ''}
          actualFingerprint={mismatch?.actualFingerprint ?? ''}
          hostKeyType={mismatch?.hostKeyType ?? ''}
          onDismiss={() => {
            setMismatch(null);
            setPendingAction(null);
          }}
          onReplace={handleReplaceHostKey}
        />
        <ConfirmDialog
          visible={removeVisible}
          destructive
          title="Remove server?"
          message="Deletes this server configuration, stored credentials, and pinned host key from Flux. Remote files are untouched."
          confirmLabel="Remove"
          onDismiss={() => setRemoveVisible(false)}
          onConfirm={handleRemoveServer}
        />
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: Space.edge, paddingTop: 4 },
  banner: {
    flexDirection: 'row',
    gap: 10,
    borderRadius: Shape.large,
    padding: 14,
    marginBottom: 16,
    alignItems: 'flex-start',
  },
  section: { marginBottom: 20 },
  card: { borderWidth: 1, borderRadius: Shape.large, padding: 16, gap: 16 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  keyActions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  pubBox: { borderRadius: Shape.medium, padding: 12, gap: 6 },
  pubHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  maskedLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pubText: { fontSize: 11, lineHeight: 16 },
  maskedDots: { letterSpacing: 1.5, fontSize: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  iconBubble: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
