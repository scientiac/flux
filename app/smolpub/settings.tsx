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
import { cleanDomain, disconnectSmolPub, getSmolToken, journalAddresses, setSmolProfile, setSmolToken, SMOLPUB_HOST, useSmolPub } from '../../lib/smolpub';
import { useAppNavigation } from '../../hooks/use-app-navigation';

/** Connect / configure Smol Pub: username (for addresses + confirmation) and the CLI token. */
export default function SmolPubSettings() {
    const theme = useTheme();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { setup } = useLocalSearchParams<{ setup?: string }>();
    const { showToast } = useAppContext();
    const smol = useSmolPub();

    const [username, setUsername] = useState(smol.profile.username ?? '');
    const [domain, setDomain] = useState(smol.profile.domain ?? '');
    const [description, setDescription] = useState(smol.profile.description ?? '');
    const [token, setToken] = useState('');
    const [tokenLoaded, setTokenLoaded] = useState(false);
    const [showToken, setShowToken] = useState(false);
    const [removeVisible, setRemoveVisible] = useState(false);
    const [disconnectVisible, setDisconnectVisible] = useState(false);
    const { backToSites } = useAppNavigation();
    const configured = smol.hasToken || !!smol.profile.username || !!smol.profile.domain || smol.posts.length > 0;
    const postCount = smol.posts.length;

    const disconnect = async (deletePosts: boolean) => {
        setDisconnectVisible(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await disconnectSmolPub({ deletePosts });
        showToast(deletePosts || postCount === 0 ? 'Smol Pub removed from Flux' : 'Smol Pub account removed; posts kept on this device', 'success');
        backToSites();
    };

    useEffect(() => {
        getSmolToken().then(t => { setToken(t ?? ''); setTokenLoaded(true); });
    }, []);

    const cleanUser = username.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.smol\.pub\/?$/, '');
    const userValid = !cleanUser || /^[a-z0-9_-]+$/.test(cleanUser);
    const cleanDom = cleanDomain(domain);
    const domainValid = !cleanDom || /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(cleanDom);

    const save = async () => {
        if (!userValid || !domainValid) return;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await setSmolProfile({ username: cleanUser, domain: cleanDom, description });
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

    const meta = { web: ['web', 'Web'], gemini: ['rocket-launch-outline', 'Gemini'], gopher: ['console-line', 'Gopher'], feed: ['rss', 'Feed'] } as const;
    const addresses = userValid && domainValid
        ? journalAddresses(cleanUser || undefined, cleanDom || undefined).map(a => ({ icon: meta[a.kind][0], label: meta[a.kind][1], value: a.url }))
        : [];

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title={setup ? 'Connect Smol Pub' : 'Smol Pub settings'}
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
                actions={[
                    // Same place and style as "Remove site" in GitHub site settings.
                    ...(configured && !setup ? [{ icon: 'delete-outline', label: 'Remove Smol Pub from Flux', tone: 'danger' as const, onPress: () => { Haptics.selectionAsync(); setDisconnectVisible(true); } }] : []),
                    { icon: 'content-save-outline', label: 'Save', text: 'Save', tone: 'filled', onPress: save, disabled: !userValid || !domainValid || !tokenLoaded },
                ]}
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
                            label="Description (optional)"
                            value={description}
                            onChangeText={setDescription}
                            placeholder="Notes from the small internet"
                            maxLength={80}
                            left={<Field.Icon icon="text-short" />}
                        />
                        <Hint>Your own line under the journal&apos;s name on the site list.</Hint>
                    </View>
                    <View>
                        <Field
                            surface="screen"
                            label="Custom domain (optional)"
                            value={domain}
                            onChangeText={setDomain}
                            autoCapitalize="none"
                            autoCorrect={false}
                            keyboardType="url"
                            placeholder="your-domain.com"
                            error={!domainValid}
                            left={<Field.Icon icon="earth" />}
                        />
                        <Hint>{domainValid ? 'If you attached a domain in smol.pub \u2192 Settings \u2192 Domain. Web and Gemini use it; Gopher stays on smol.pub.' : 'Enter just the domain, like example.com.'}</Hint>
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

                <Section title="Manage on smol.pub">
                    <Pressable onPress={() => router.push('/smolpub/web')} style={styles.addrRow} accessibilityRole="button">
                        <View style={[styles.iconBubble, { backgroundColor: theme.colors.primaryContainer }]}>
                            <MaterialCommunityIcons name="view-dashboard-outline" size={18} color={theme.colors.onPrimaryContainer} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text variant="titleSmall" style={{ color: theme.colors.onSurface, fontWeight: '700' }}>Open your smol.pub dashboard</Text>
                            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2, lineHeight: 17 }}>
                                Files & images, pages, theme & CSS, header & footer, domain and export: smol.pub&apos;s own site, inside Flux{smol.hasToken ? ', signed in with your token' : ''}.
                            </Text>
                        </View>
                        <MaterialCommunityIcons name="chevron-right" size={22} color={theme.colors.onSurfaceVariant} />
                    </Pressable>
                </Section>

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
                    visible={disconnectVisible}
                    title="Remove Smol Pub?"
                    message={postCount
                        ? `Your journal on smol.pub isn't affected. What about the ${postCount} post${postCount === 1 ? '' : 's'} saved on this device?`
                        : "Your journal on smol.pub isn't affected."}
                    confirmLabel="Remove"
                    destructive
                    onDismiss={() => setDisconnectVisible(false)}
                    onConfirm={() => disconnect(false)}
                    stackedActions={postCount ? [
                        { label: 'Remove account, keep posts', icon: 'account-remove-outline', tone: 'tonal', onPress: () => disconnect(false) },
                        { label: 'Remove everything', icon: 'delete-outline', tone: 'danger', onPress: () => disconnect(true) },
                    ] : undefined}
                />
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
