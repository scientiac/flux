import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Portal, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmDialog from '../../components/ConfirmDialog';
import Field from '../../components/Field';
import TopBar from '../../components/TopBar';
import { Shape, Space } from '../../constants/theme';
import { useAppContext } from '../../context/AppContext';
import { getSmolToken, journalUrl, setSmolProfile, setSmolToken, SMOLPUB_HOST, useSmolPub } from '../../lib/smolpub';

/** Connect / configure Smol Pub: username (for addresses + confirmation) and the CLI token. */
export default function SmolPubSettings() {
    const theme = useTheme();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { setup } = useLocalSearchParams<{ setup?: string }>();
    const { showToast } = useAppContext();
    const smol = useSmolPub();

    const [username, setUsername] = useState(smol.profile.username ?? '');
    const [token, setToken] = useState('');
    const [tokenLoaded, setTokenLoaded] = useState(false);
    const [showToken, setShowToken] = useState(false);
    const [removeVisible, setRemoveVisible] = useState(false);

    useEffect(() => {
        getSmolToken().then(t => { setToken(t ?? ''); setTokenLoaded(true); });
    }, []);

    const cleanUser = username.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.smol\.pub\/?$/, '');
    const userValid = !cleanUser || /^[a-z0-9_-]+$/.test(cleanUser);

    const save = async () => {
        if (!userValid) return;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await setSmolProfile({ username: cleanUser });
        await setSmolToken(token);
        showToast(token.trim() ? 'Smol Pub connected' : 'Smol Pub settings saved', 'success');
        // First-time setup continues into the journal; otherwise go back where we came from.
        if (setup) router.replace('/smolpub');
        else if (router.canGoBack()) router.back();
        else router.replace('/smolpub');
    };

    const pasteToken = async () => {
        const text = (await Clipboard.getStringAsync()).trim();
        if (text) { setToken(text); Haptics.selectionAsync(); }
    };

    const addresses = cleanUser && userValid ? [
        { icon: 'web', label: 'Web', value: journalUrl(cleanUser)! },
        { icon: 'rocket-launch-outline', label: 'Gemini', value: `gemini://${cleanUser}.smol.pub` },
        { icon: 'console-line', label: 'Gopher', value: `gopher://smol.pub/1/${cleanUser}` },
        { icon: 'rss', label: 'Feed', value: `${journalUrl(cleanUser)}/atom.xml` },
    ] : [];

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title={setup ? 'Connect Smol Pub' : 'Smol Pub settings'}
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
                actions={[{ icon: 'content-save-outline', label: 'Save', text: 'Save', tone: 'filled', onPress: save, disabled: !userValid || !tokenLoaded }]}
            />

            <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 48 + insets.bottom }]} keyboardShouldPersistTaps="handled">
                <View style={[styles.hero, { backgroundColor: theme.colors.primaryContainer }]}>
                    <MaterialCommunityIcons name="notebook-heart-outline" size={30} color={theme.colors.onPrimaryContainer} />
                    <View style={{ flex: 1 }}>
                        <Text variant="titleMedium" style={{ color: theme.colors.onPrimaryContainer, fontWeight: '800' }}>Your journal on the small internet</Text>
                        <Text variant="bodySmall" style={{ color: theme.colors.onPrimaryContainer, opacity: 0.85, marginTop: 4, lineHeight: 18 }}>
                            Write in gemtext and publish to smol.pub: on the Web, Gemini and Gopher at once.
                        </Text>
                    </View>
                </View>

                <Section title="Account">
                    <View>
                        <Field
                            surface="screen"
                            label="Username"
                            value={username}
                            onChangeText={setUsername}
                            autoCapitalize="none"
                            autoCorrect={false}
                            placeholder="m15o"
                            error={!userValid}
                            left={<Field.Icon icon="account-outline" />}
                            right={<Field.Affix text=".smol.pub" />}
                        />
                        <Hint>{userValid ? 'Used to show your journal’s addresses and to confirm posts went live.' : 'Only letters, numbers, "-" and "_".'}</Hint>
                    </View>
                    <View>
                        <Field
                            surface="screen"
                            label="Token"
                            value={token}
                            onChangeText={setToken}
                            autoCapitalize="none"
                            autoCorrect={false}
                            secureTextEntry={!showToken}
                            placeholder="Paste from smol.pub → Settings"
                            left={<Field.Icon icon="key-outline" />}
                            right={<Field.Icon icon={showToken ? 'eye-off-outline' : 'eye-outline'} onPress={() => setShowToken(v => !v)} />}
                        />
                        <View style={styles.tokenRow}>
                            <Hint>Same token the smolpub.sh CLI uses. Stored in the device’s secure storage.</Hint>
                        </View>
                        <View style={styles.inlineActions}>
                            <Chip icon="content-paste" label="Paste token" onPress={pasteToken} />
                            <Chip icon="open-in-new" label="Open smol.pub" onPress={() => Linking.openURL(SMOLPUB_HOST)} />
                            {smol.hasToken ? <Chip icon="key-remove" label="Remove token" danger onPress={() => setRemoveVisible(true)} /> : null}
                        </View>
                    </View>
                </Section>

                {addresses.length ? (
                    <Section title="Your journal">
                        {addresses.map(a => (
                            <Pressable
                                key={a.label}
                                onPress={() => { Clipboard.setStringAsync(a.value); showToast(`${a.label} address copied`, 'success'); }}
                                onLongPress={() => Linking.openURL(a.value).catch(() => {})}
                                style={styles.addrRow}
                                accessibilityHint="Tap to copy, hold to open"
                            >
                                <View style={[styles.iconBubble, { backgroundColor: theme.colors.secondaryContainer }]}>
                                    <MaterialCommunityIcons name={a.icon as any} size={18} color={theme.colors.onSecondaryContainer} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>{a.label}</Text>
                                    <Text variant="bodyMedium" numberOfLines={1} style={{ color: theme.colors.onSurface, fontWeight: '600' }}>{a.value}</Text>
                                </View>
                                <MaterialCommunityIcons name="content-copy" size={18} color={theme.colors.onSurfaceVariant} />
                            </Pressable>
                        ))}
                    </Section>
                ) : null}

                <View style={[styles.tip, { backgroundColor: theme.colors.tertiaryContainer }]}>
                    <MaterialCommunityIcons name="lightbulb-on-outline" size={22} color={theme.colors.onTertiaryContainer} />
                    <Text variant="bodySmall" style={{ flex: 1, color: theme.colors.onTertiaryContainer, lineHeight: 19 }}>
                        <Text style={{ fontWeight: '700', color: theme.colors.onTertiaryContainer }}>Works with smolpub.sh: </Text>
                        posts are sent exactly like the CLI does, and any post can be copied out as a CLI file (title line, blank line, gemtext).
                    </Text>
                </View>
            </ScrollView>

            <Portal>
                <ConfirmDialog
                    visible={removeVisible}
                    destructive
                    title="Remove token?"
                    message="Flux won't be able to publish until you add it again. Your posts stay on this device and on smol.pub."
                    confirmLabel="Remove"
                    onDismiss={() => setRemoveVisible(false)}
                    onConfirm={async () => { setRemoveVisible(false); await setSmolToken(null); setToken(''); showToast('Token removed', 'info'); }}
                />
            </Portal>
        </View>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    const theme = useTheme();
    return (
        <View style={styles.section}>
            <Text variant="labelLarge" style={{ color: theme.colors.primary, fontWeight: '700', letterSpacing: 0.4, marginLeft: 4, marginBottom: 8 }}>{title.toUpperCase()}</Text>
            <View style={[styles.card, { borderColor: theme.colors.outlineVariant }]}>{children}</View>
        </View>
    );
}

function Hint({ children }: { children: React.ReactNode }) {
    const theme = useTheme();
    return <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 6, marginLeft: 4 }}>{children}</Text>;
}

function Chip({ icon, label, onPress, danger }: { icon: string; label: string; onPress: () => void; danger?: boolean }) {
    const theme = useTheme();
    const bg = danger ? theme.colors.errorContainer : theme.colors.secondaryContainer;
    const fg = danger ? theme.colors.onErrorContainer : theme.colors.onSecondaryContainer;
    return (
        <Pressable onPress={onPress} style={({ pressed }) => [styles.chip, { backgroundColor: bg, opacity: pressed ? 0.8 : 1 }]}>
            <MaterialCommunityIcons name={icon as any} size={16} color={fg} />
            <Text variant="labelLarge" style={{ color: fg, fontWeight: '600' }}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { paddingHorizontal: Space.edge, paddingTop: 4 },
    hero: { flexDirection: 'row', gap: 14, alignItems: 'center', borderRadius: Shape.extraLarge, padding: 20, marginBottom: 20 },
    section: { marginBottom: 20 },
    card: { borderWidth: 1, borderRadius: Shape.large, padding: 16, gap: 18 },
    tokenRow: {},
    inlineActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: Shape.full, paddingHorizontal: 12, paddingVertical: 8 },
    addrRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    iconBubble: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    tip: { flexDirection: 'row', gap: 12, borderRadius: Shape.large, padding: 16, alignItems: 'flex-start' },
});
