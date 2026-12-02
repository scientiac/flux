import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import React, { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, ScrollView, StyleSheet, Text as RNText, TextInput, View } from 'react-native';
import { Button, Dialog, Portal, Text, useTheme } from 'react-native-paper';
import * as Clipboard from 'expo-clipboard';
import Field from '../../components/Field';
import Animated, { useAnimatedKeyboard, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmDialog, { Em } from '../../components/ConfirmDialog';
import FloatingToolbar from '../../components/expressive/FloatingToolbar';
import { EditorSkeleton } from '../../components/Skeleton';
import SlidingTabContainer from '../../components/SlidingTabContainer';
import GemtextView from '../../components/smolpub/GemtextView';
import TabSwitcher from '../../components/TabSwitcher';
import TopBar from '../../components/TopBar';
import { useAppContext } from '../../context/AppContext';
import {
    getSmolPost, isImageLink, journalHost, markPublished, publishSmolPost, removeSmolPost, slugify, SmolPost, statusOf, upsertSmolPost, useSmolPub, validate,
} from '../../lib/smolpub';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });
const tabs = [
    { value: 'write', label: 'Write', icon: 'pencil' },
    { value: 'preview', label: 'Preview', icon: 'eye' },
];

export default function SmolPubEditorScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const smol = useSmolPub();
    const theme = useTheme();
    const router = useRouter();
    const post = smol.posts.find(p => p.id === id);

    if (!smol.loaded) {
        return <View style={{ flex: 1, backgroundColor: theme.colors.background }}><TopBar title="Smol Pub" onBack={() => router.back()} /><EditorSkeleton /></View>;
    }
    if (!post) {
        return (
            <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
                <TopBar title="Smol Pub" onBack={() => router.back()} />
                <Text variant="bodyLarge" style={{ textAlign: 'center', marginTop: 48, color: theme.colors.onSurfaceVariant }}>This post isn&apos;t on this device any more.</Text>
            </View>
        );
    }
    return <SmolPubEditor key={post.id} post={post} username={smol.profile.username} domain={smol.profile.domain} hasToken={smol.hasToken} />;
}

function SmolPubEditor({ post, username, domain, hasToken }: { post: SmolPost; username?: string; domain?: string; hasToken: boolean }) {
    const theme = useTheme();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { showToast } = useAppContext();

    const [title, setTitle] = useState(post.title);
    const [slug, setSlug] = useState(post.slug);
    const [body, setBody] = useState(post.body);
    // The slug follows the title until it's edited by hand or the post has been published.
    const [slugTouched, setSlugTouched] = useState(!!post.publishedAt || (!!post.slug && post.slug !== slugify(post.title)));
    const [mode, setMode] = useState('write');
    const tabIndex = useSharedValue(0);
    const [publishing, setPublishing] = useState(false);
    const [confirmVisible, setConfirmVisible] = useState(false);
    const [leaveVisible, setLeaveVisible] = useState(false);
    const [selection, setSelection] = useState({ start: 0, end: 0 });

    const bodyRef = useRef<React.ComponentRef<typeof TextInput>>(null);
    const titleRef = useRef<React.ComponentRef<typeof TextInput>>(null);
    // What this editing session started from (updated on publish): drives "changed" checks.
    const [baseline, setBaseline] = useState({ title: post.title, slug: post.slug, body: post.body });
    const latest = useRef({ title, slug, body });
    useEffect(() => { latest.current = { title, slug, body }; }, [title, slug, body]);

    const current = (): SmolPost => ({ ...(getSmolPost(post.id) ?? post), ...latest.current });
    const status = statusOf({ ...post, ...(getSmolPost(post.id) ?? {}), title, slug, body });
    const problem = validate({ title, slug });
    const slugChangedSincePublish = !!post.publishedSlug && slug !== post.publishedSlug;

    // ---- autosave (local, debounced)
    useEffect(() => {
        const stored = getSmolPost(post.id);
        if (stored && stored.title === title && stored.slug === slug && stored.body === body) return;
        const t = setTimeout(() => upsertSmolPost({ ...current(), updatedAt: new Date().toISOString() }), 400);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [title, slug, body]);

    const flush = () => {
        const stored = getSmolPost(post.id);
        if (!stored || stored.title !== latest.current.title || stored.slug !== latest.current.slug || stored.body !== latest.current.body) {
            upsertSmolPost({ ...current(), updatedAt: new Date().toISOString() });
        }
    };

    const onTitle = (t: string) => {
        const single = t.replace(/[\r\n]+/g, ' ');
        setTitle(single);
        if (!slugTouched) setSlug(slugify(single));
    };

    // ---- keyboard: keep the editor (and the toolbar) above it
    const keyboard = useAnimatedKeyboard({ isStatusBarTranslucentAndroid: true, isNavigationBarTranslucentAndroid: true });
    const keyboardPadding = useAnimatedStyle(() => ({ paddingBottom: Math.max(keyboard.height.value, insets.bottom) }));
    useEffect(() => {
        const sub = Keyboard.addListener('keyboardDidHide', () => { bodyRef.current?.blur(); titleRef.current?.blur(); });
        return () => sub.remove();
    }, []);

    // Keep the cursor visible once the keyboard is up (same approach as the post editor).
    const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
    const scrollY = useRef(0);
    const viewportH = useRef(0);
    const bodyTop = useRef(0);
    const selectionRef = useRef(selection);
    useEffect(() => { selectionRef.current = selection; }, [selection]);
    const [caretProbe, setCaretProbe] = useState<string | null>(null);
    useEffect(() => {
        const sub = Keyboard.addListener('keyboardDidShow', () => {
            if (bodyRef.current?.isFocused()) setCaretProbe(latest.current.body.slice(0, selectionRef.current.end));
        });
        return () => sub.remove();
    }, []);
    const onCaretMeasured = useCallback((h: number) => {
        setCaretProbe(null);
        const LINE = 26;
        // The probe's height includes the body's padding (8 top, 24 bottom): the cursor line ends at top + h - 24.
        const caret = bodyTop.current + h - 24;
        if (caret + LINE * 4 > scrollY.current + viewportH.current) {
            scrollRef.current?.scrollTo({ y: caret + LINE * 4 - viewportH.current, animated: true });
        }
    }, []);

    // ---- gemtext helpers
    const lineStartAt = (text: string, pos: number) => text.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
    const insertAt = (text: string, cursorFrom?: number, cursorTo?: number) => {
        const { start, end } = selectionRef.current;
        const b = latest.current.body;
        const next = b.slice(0, start) + text + b.slice(end);
        setBody(next);
        const a = start + (cursorFrom ?? text.length), z = start + (cursorTo ?? cursorFrom ?? text.length);
        setTimeout(() => { bodyRef.current?.focus(); bodyRef.current?.setSelection?.(a, z); }, 30);
    };
    /** Toggle a line prefix ("# ", "* ", "> ") on the current line. */
    const togglePrefix = (prefix: string) => {
        Haptics.selectionAsync();
        const b = latest.current.body;
        const ls = lineStartAt(b, selectionRef.current.start);
        const line = b.slice(ls).split('\n')[0];
        const stripped = line.replace(/^(#{1,3} |\* |> ?)/, '');
        const nextLine = line.startsWith(prefix) ? stripped : prefix + stripped;
        const next = b.slice(0, ls) + nextLine + b.slice(ls + line.length);
        setBody(next);
        const caret = ls + nextLine.length;
        setTimeout(() => { bodyRef.current?.focus(); bodyRef.current?.setSelection?.(caret, caret); }, 30);
    };
    const onOwnLine = (snippet: string) => {
        const { start } = selectionRef.current;
        const b = latest.current.body;
        const before = start > 0 && b[start - 1] !== '\n' ? '\n' : '';
        const after = b[start] && b[start] !== '\n' ? '\n' : '';
        return { text: before + snippet + after, offset: before.length };
    };
    const insertLink = () => {
        Haptics.selectionAsync();
        const { text, offset } = onOwnLine('=> https:// Link text');
        insertAt(text, offset + 3, offset + 11); // select "https://"
    };
    // Images: smol.pub shows any linked image inline. Upload in smol.pub's Files, paste the link here.
    const [imageVisible, setImageVisible] = useState(false);
    const [imageUrl, setImageUrl] = useState('');
    const [imageCaption, setImageCaption] = useState('');
    const openImageDialog = async () => {
        Haptics.selectionAsync();
        Keyboard.dismiss();
        const clip = (await Clipboard.getStringAsync()).trim();
        setImageUrl(/^https?:\/\/\S+$/i.test(clip) && isImageLink(clip) ? clip : '');
        setImageCaption('');
        setImageVisible(true);
    };
    const insertImage = () => {
        const url = imageUrl.trim();
        if (!/^(https?:)?\/\/\S+$|^\/\S+$/i.test(url)) { showToast('Paste a full image link, like https://site.com/photo.jpg', 'error'); return; }
        setImageVisible(false);
        const { text } = onOwnLine(`=> ${url}${imageCaption.trim() ? ' ' + imageCaption.trim() : ''}`);
        insertAt(text);
    };

    const insertPre = () => {
        Haptics.selectionAsync();
        const { text, offset } = onOwnLine('```\n\n```');
        insertAt(text, offset + 4);
    };

    // ---- publishing
    const startPublish = () => {
        Keyboard.dismiss();
        flush();
        if (problem) { showToast(problem, 'error'); return; }
        if (!hasToken) {
            showToast('Add your Smol Pub token first', 'info');
            router.push('/smolpub/settings');
            return;
        }
        setConfirmVisible(true);
    };

    const doPublish = async (thenLeave = false) => {
        setConfirmVisible(false);
        const toSend = current();
        setPublishing(true);
        showToast(toSend.publishedSlug === toSend.slug ? 'Updating on smol.pub…' : 'Publishing to smol.pub…', 'info');
        try {
            const res = await publishSmolPost(toSend);
            markPublished(toSend);
            setBaseline({ title: toSend.title, slug: toSend.slug, body: toSend.body });
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            showToast(
                res.confirmed
                    ? (res.outcome === 'created' ? 'Published to smol.pub' : 'Updated on smol.pub')
                    : 'Sent to smol.pub, but it didn’t confirm. Check your journal.',
                res.confirmed ? 'success' : 'info',
            );
            if (thenLeave) leave();
        } catch (e: any) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            showToast(e?.message || 'Publishing failed', 'error');
            if (e?.kind === 'auth') router.push('/smolpub/settings');
        } finally {
            setPublishing(false);
        }
    };

    // ---- leaving
    const leave = () => {
        Keyboard.dismiss();
        if (router.canGoBack()) router.back();
        else router.replace('/smolpub');
    };
    const isEmpty = !title.trim() && !body.trim();
    const changedThisSession = title !== baseline.title || slug !== baseline.slug || body !== baseline.body;

    const requestLeave = () => {
        Keyboard.dismiss();
        // An untouched, empty, never-published post just disappears.
        if (isEmpty && !post.publishedAt) { removeSmolPost(post.id); leave(); return; }
        flush();
        Haptics.selectionAsync();
        setLeaveVisible(true);
    };
    // Back is only ours while this screen is in front: with the smol.pub window or settings
    // pushed on top, their back must go back to here, not open the leave dialog.
    const onBackRef = useRef(() => true);
    useEffect(() => {
        onBackRef.current = () => {
            if (leaveVisible) setLeaveVisible(false);
            else if (confirmVisible) setConfirmVisible(false);
            else requestLeave();
            return true;
        };
    });
    useFocusEffect(useCallback(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => onBackRef.current());
        return () => sub.remove();
    }, []));

    const discard = () => {
        setLeaveVisible(false);
        const stored = getSmolPost(post.id) ?? post;
        if (stored.publishedCopy) {
            // Back to exactly what's on smol.pub.
            upsertSmolPost({ ...stored, ...stored.publishedCopy, updatedAt: stored.publishedAt ?? stored.updatedAt });
        } else if (changedThisSession && (baseline.title || baseline.body)) {
            upsertSmolPost({ ...stored, ...baseline });
        } else {
            removeSmolPost(post.id);
        }
        leave();
    };

    const switchMode = (val: string) => {
        tabIndex.set(val === 'preview' ? 1 : 0);
        Haptics.selectionAsync();
        if (val === 'preview') Keyboard.dismiss();
        startTransition(() => setMode(val));
    };

    const statusLine =
        publishing ? 'Publishing…'
            : status === 'published' ? 'Published on smol.pub'
                : status === 'edited' ? 'Unpublished changes'
                    : 'Not published yet';

    const hasUnpublished = status !== 'published';
    const leaveMessage =
        status === 'published' && !changedThisSession ? 'Everything is published.'
            : status === 'unpublished' ? 'This post is saved on your device but isn’t on smol.pub yet.'
                : 'You have changes that aren’t on smol.pub yet.';

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title={slug ? slug : 'New post'}
                subtitle={statusLine}
                onBack={requestLeave}
                actions={[{
                    icon: 'cloud-upload-outline',
                    label: status === 'unpublished' || slugChangedSincePublish ? 'Publish' : 'Update',
                    text: status === 'unpublished' || slugChangedSincePublish ? 'Publish' : 'Update',
                    tone: 'filled',
                    onPress: startPublish,
                    disabled: publishing || (status === 'published'),
                    loading: publishing,
                }]}
            />

            <View style={styles.tabContainer}>
                <TabSwitcher value={mode} onChange={switchMode} buttons={tabs} style={{ marginHorizontal: 16 }} />
            </View>

            <Animated.View style={[{ flex: 1 }, keyboardPadding]}>
                <SlidingTabContainer index={tabIndex} selectedIndex={mode === 'preview' ? 1 : 0}>
                    {/* Write */}
                    <View style={{ flex: 1 }}>
                        <ScrollView
                            ref={scrollRef}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={{ flexGrow: 1, paddingBottom: 120 }}
                            scrollEventThrottle={16}
                            onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }}
                            onLayout={e => { viewportH.current = e.nativeEvent.layout.height; }}
                        >
                            <TextInput
                                ref={titleRef}
                                value={title}
                                onChangeText={onTitle}
                                placeholder="Title"
                                placeholderTextColor={theme.colors.onSurfaceVariant}
                                style={[styles.title, { color: theme.colors.onSurface }]}
                                selectionColor={theme.colors.primary}
                                cursorColor={theme.colors.primary}
                                returnKeyType="next"
                                blurOnSubmit={false}
                                onSubmitEditing={() => bodyRef.current?.focus()}
                                multiline={false}
                            />
                            <View style={[styles.slugRow, { backgroundColor: theme.colors.elevation.level1, borderColor: slugChangedSincePublish || (problem && slug !== '' && /slug/i.test(problem)) ? theme.colors.error : theme.colors.outlineVariant }]}>
                                <RNText numberOfLines={1} style={[styles.slugPrefix, { color: theme.colors.onSurfaceVariant }]}>
                                    {(journalHost(username, domain) ?? 'you.smol.pub') + '/'}
                                </RNText>
                                <TextInput
                                    value={slug}
                                    onChangeText={t => { setSlugTouched(true); setSlug(slugify(t.replace(/\s+/g, '-')) || ''); }}
                                    placeholder="slug"
                                    placeholderTextColor={theme.colors.onSurfaceVariant}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    style={[styles.slugInput, { color: theme.colors.onSurface }]}
                                    selectionColor={theme.colors.primary}
                                    cursorColor={theme.colors.primary}
                                />
                            </View>
                            {slugChangedSincePublish ? (
                                <Text variant="bodySmall" style={[styles.note, { color: theme.colors.error }]}>
                                    Published as &ldquo;{post.publishedSlug}&rdquo;. A new slug publishes a new post; the old one stays.
                                </Text>
                            ) : null}
                            <View style={[styles.divider, { backgroundColor: theme.colors.outlineVariant }]} />
                            <View onLayout={e => { bodyTop.current = e.nativeEvent.layout.y; }}>
                                {caretProbe !== null && (
                                    <RNText style={[styles.body, styles.probe, { color: 'transparent' }]} pointerEvents="none" onLayout={e => onCaretMeasured(e.nativeEvent.layout.height)}>
                                        {caretProbe + '​'}
                                    </RNText>
                                )}
                                <TextInput
                                    ref={bodyRef}
                                    value={body}
                                    onChangeText={setBody}
                                    onSelectionChange={e => setSelection(e.nativeEvent.selection)}
                                    multiline
                                    scrollEnabled={false}
                                    textAlignVertical="top"
                                    placeholder={'Write in gemtext…\n\n## A heading\n* a list item\n> a quote\n=> https://example.com a link'}
                                    placeholderTextColor={theme.colors.onSurfaceVariant}
                                    style={[styles.body, { color: theme.colors.onSurface }]}
                                    selectionColor={theme.colors.primary}
                                    cursorColor={theme.colors.primary}
                                    autoCapitalize="sentences"
                                />
                            </View>
                        </ScrollView>
                        {mode === 'write' && (
                            <FloatingToolbar
                                style={styles.toolbar}
                                actions={[
                                    { key: 'h', symbol: require('../../assets/symbols/format_h1.xml'), fallbackIcon: 'format-header-pound', label: 'Heading', onPress: () => togglePrefix('# ') },
                                    { key: 'list', symbol: require('../../assets/symbols/format_list_bulleted.xml'), fallbackIcon: 'format-list-bulleted', label: 'List item', onPress: () => togglePrefix('* ') },
                                    { key: 'quote', symbol: require('../../assets/symbols/format_quote.xml'), fallbackIcon: 'format-quote-close', label: 'Quote', onPress: () => togglePrefix('> ') },
                                    { key: 'pre', symbol: require('../../assets/symbols/code_blocks.xml'), fallbackIcon: 'code-braces', label: 'Preformatted block', onPress: insertPre },
                                    { key: 'link', symbol: require('../../assets/symbols/add_link.xml'), fallbackIcon: 'link-plus', label: 'Link', onPress: insertLink },
                                    { key: 'image', symbol: require('../../assets/symbols/add_photo_alternate.xml'), fallbackIcon: 'image-plus', label: 'Image', onPress: openImageDialog },
                                ]}
                            />
                        )}
                    </View>

                    {/* Preview: how the post reads on smol.pub */}
                    <View style={{ flex: 1 }}>
                        <ScrollView contentContainerStyle={styles.preview}>
                            <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                                {new Date(post.publishedAt ?? post.createdAt).toISOString().slice(0, 10)}
                            </Text>
                            <Text variant="headlineMedium" style={{ fontWeight: '800', color: theme.colors.onSurface, marginTop: 4, marginBottom: 12 }}>
                                {title || 'Untitled'}
                            </Text>
                            {body.trim() ? <GemtextView source={body} username={username} domain={domain} /> : (
                                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, fontStyle: 'italic' }}>Nothing written yet.</Text>
                            )}
                        </ScrollView>
                    </View>
                </SlidingTabContainer>
            </Animated.View>

            <Portal>
                <Dialog visible={imageVisible} onDismiss={() => setImageVisible(false)} style={{ borderRadius: 28 }}>
                    <Dialog.Title style={{ fontSize: 20, lineHeight: 26 }}>Insert image</Dialog.Title>
                    <Dialog.Content style={{ gap: 12 }}>
                        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                            Paste a link to an image on any website, or upload one in smol.pub&apos;s Files and copy its link there.
                        </Text>
                        <Field label="Image link" value={imageUrl} onChangeText={setImageUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://any-site.com/photo.jpg" />
                        {imageUrl.trim() && !isImageLink(imageUrl.trim()) ? (
                            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                                smol.pub only shows links ending in .jpg, .png, .gif, .webp or .svg as images; this one will appear as a normal link.
                            </Text>
                        ) : null}
                        <Field label="Caption (optional)" value={imageCaption} onChangeText={setImageCaption} />
                    </Dialog.Content>
                    <Dialog.Actions style={{ flexWrap: 'wrap' }}>
                        <Button icon="upload" onPress={() => { setImageVisible(false); router.push('/smolpub/web'); }}>Upload on smol.pub</Button>
                        <Button onPress={() => setImageVisible(false)}>Cancel</Button>
                        <Button mode="contained" style={{ borderRadius: 20 }} onPress={insertImage}>Insert</Button>
                    </Dialog.Actions>
                </Dialog>
                <ConfirmDialog
                    visible={confirmVisible}
                    title={status === 'unpublished' || slugChangedSincePublish ? 'Publish to smol.pub?' : 'Update on smol.pub?'}
                    message={
                        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                            <Em>{slug}</Em> goes to your journal on the Web, Gemini and Gopher.
                        </Text>
                    }
                    confirmLabel={status === 'unpublished' || slugChangedSincePublish ? 'Publish' : 'Update'}
                    onDismiss={() => setConfirmVisible(false)}
                    onConfirm={() => doPublish(false)}
                />
                <ConfirmDialog
                    visible={leaveVisible}
                    title={hasUnpublished ? 'Not on smol.pub yet' : 'Leave editor?'}
                    message={leaveMessage}
                    cancelLabel="Stay"
                    confirmLabel="Leave"
                    onDismiss={() => setLeaveVisible(false)}
                    onConfirm={() => { setLeaveVisible(false); leave(); }}
                    stackedActions={!hasUnpublished ? undefined : [
                        {
                            label: status === 'unpublished' || slugChangedSincePublish ? 'Publish' : 'Update on smol.pub',
                            icon: 'cloud-upload-outline',
                            tone: 'filled',
                            onPress: () => {
                                setLeaveVisible(false);
                                if (problem) { showToast(problem, 'error'); return; }
                                if (!hasToken) { router.push('/smolpub/settings'); return; }
                                doPublish(true);
                            },
                        },
                        { label: 'Keep on this device', icon: 'content-save-outline', tone: 'tonal', onPress: () => { setLeaveVisible(false); flush(); leave(); } },
                        { label: post.publishedCopy ? 'Discard changes' : 'Discard post', icon: 'delete-outline', tone: 'danger', onPress: discard },
                    ]}
                />
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    tabContainer: { paddingBottom: 12 },
    // 28dp side margins keep text out of the edge back-gesture zones (as in the post editor).
    title: { marginHorizontal: 28, marginTop: 12, fontSize: 26, lineHeight: 34, fontWeight: '800', paddingVertical: 6 },
    slugRow: { marginHorizontal: 24, marginTop: 6, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, minHeight: 42 },
    slugPrefix: { fontFamily: mono, fontSize: 13, maxWidth: '55%' },
    slugInput: { flex: 1, fontFamily: mono, fontSize: 13, paddingVertical: 8 },
    note: { marginHorizontal: 28, marginTop: 6 },
    divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 24, marginTop: 16 },
    body: { marginHorizontal: 28, paddingTop: 8, paddingBottom: 24, fontSize: 17, lineHeight: 26, minHeight: 240 },
    probe: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0, minHeight: 0 },
    toolbar: { position: 'absolute', bottom: 16, alignSelf: 'center' },
    preview: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 64 },
});
