import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as ExpoSplashScreen from 'expo-splash-screen';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, type GestureResponderEvent, Linking, Pressable, StyleSheet, View } from 'react-native';
import { Portal, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmDialog, { Em } from '../../components/ConfirmDialog';
import ExpressiveFab from '../../components/expressive/ExpressiveFab';
import ItemMenu, { type ItemMenuHandle, type MenuEntry } from '../../components/ItemMenu';
import PostCard from '../../components/PostCard';
import SearchField from '../../components/SearchField';
import { CardGridSkeleton } from '../../components/Skeleton';
import TopBar from '../../components/TopBar';
import { Shape } from '../../constants/theme';
import { useAppContext } from '../../context/AppContext';
import {
    fromCliFile, journalUrl, markPublished, newSmolId, postUrl, previewGemtext, publishSmolPost, removeSmolPost, resolveGemLink,
    slugify, SmolPost, statusOf, timestampSlug, toCliFile, upsertSmolPost, useSmolPub, validate,
} from '../../lib/smolpub';

const relative = (iso: string) => {
    const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** Smol Pub journal: your gemtext posts on this device, and their publish state. */
export default function SmolPubJournal() {
    const theme = useTheme();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { showToast } = useAppContext();
    const smol = useSmolPub();
    const { username } = smol.profile;
    const [query, setQuery] = useState('');
    const [removing, setRemoving] = useState<SmolPost | null>(null);
    const [publishingId, setPublishingId] = useState<string | null>(null);
    const menuRef = useRef<ItemMenuHandle<SmolPost>>(null);

    useEffect(() => { ExpoSplashScreen.hideAsync(); }, []);
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (router.canGoBack()) router.back(); else router.replace('/');
            return true;
        });
        return () => sub.remove();
    }, [router]);

    const posts = useMemo(() => {
        const q = query.toLowerCase();
        return [...smol.posts]
            .filter(p => !q || p.title.toLowerCase().includes(q) || p.slug.includes(q) || p.body.toLowerCase().includes(q))
            .sort((a, b) => (b.publishedAt ?? b.updatedAt).localeCompare(a.publishedAt ?? a.updatedAt));
    }, [smol.posts, query]);

    const createPost = (seed?: { title: string; body: string }) => {
        const now = new Date();
        const post: SmolPost = {
            id: newSmolId(),
            title: seed?.title ?? '',
            slug: seed ? slugify(seed.title) || timestampSlug(now) : '',
            body: seed?.body ?? '',
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
        };
        upsertSmolPost(post);
        router.push({ pathname: '/smolpub/editor', params: { id: post.id } });
    };

    const importFromClipboard = async () => {
        const text = await Clipboard.getStringAsync();
        const parsed = text ? fromCliFile(text) : null;
        if (!parsed) {
            showToast('Copy a smolpub.sh file first: "# Title", a blank line, then the post', 'info');
            return;
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        createPost(parsed);
    };

    const quickPublish = async (post: SmolPost) => {
        const problem = validate(post);
        if (problem) { showToast(problem, 'error'); return; }
        if (!smol.hasToken) { router.push('/smolpub/settings'); return; }
        setPublishingId(post.id);
        try {
            const res = await publishSmolPost(post);
            markPublished(post);
            showToast(res.confirmed ? (res.outcome === 'created' ? 'Published to smol.pub' : 'Updated on smol.pub') : 'Sent to smol.pub, but it didn’t confirm. Check your journal.', res.confirmed ? 'success' : 'info');
        } catch (e: any) {
            showToast(e?.message || 'Publishing failed', 'error');
        } finally {
            setPublishingId(null);
        }
    };

    const menuEntries = useCallback((p: SmolPost): MenuEntry[] => {
        const st = statusOf(p);
        return [
            ...(st !== 'published' ? [{ key: 'publish', title: st === 'unpublished' ? 'Publish' : 'Update on smol.pub', icon: 'cloud-upload-outline' }] : []),
            { key: 'cli', title: 'Copy as smolpub.sh file', icon: 'console' },
            ...(p.publishedAt && username ? [{ key: 'open', title: 'Open on the web', icon: 'open-in-new' }, { key: 'link', title: 'Copy link', icon: 'link-variant' }] : []),
            { key: 'remove', title: 'Remove from device', icon: 'delete-outline', destructive: true },
        ];
    }, [username]);

    const onMenu = useCallback(async (key: string, p: SmolPost) => {
        if (key === 'publish') quickPublish(p);
        else if (key === 'cli') {
            await Clipboard.setStringAsync(toCliFile(p));
            showToast(`Copied. Save it as "${p.slug || 'post'}" and run smolpub.sh`, 'success');
        } else if (key === 'open') Linking.openURL(postUrl(username, p.publishedSlug ?? p.slug)!);
        else if (key === 'link') { await Clipboard.setStringAsync(postUrl(username, p.publishedSlug ?? p.slug)!); showToast('Link copied', 'success'); }
        else setRemoving(p);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [username, smol.hasToken]);

    const openMenu = (e: GestureResponderEvent, p: SmolPost) => {
        Haptics.selectionAsync();
        menuRef.current?.open({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }, p);
    };

    const renderPost = ({ item }: { item: SmolPost }) => {
        const st = statusOf(item);
        const { text, image } = previewGemtext(item.body);
        const img = image ? resolveGemLink(image, username) : undefined;
        const meta =
            publishingId === item.id ? 'Publishing…'
                : st === 'published' ? `Published ${relative(item.publishedAt!)}`
                    : st === 'edited' ? 'Unpublished changes'
                        : `Not published · ${relative(item.updatedAt)}`;
        return (
            <PostCard
                label={item.slug || 'untitled'}
                preview={{ title: item.title || undefined, text }}
                image={img && /^https?:/i.test(img) ? { uri: img } : undefined}
                imageName={image}
                meta={meta}
                metaAccent={st !== 'published'}
                pending={publishingId === item.id}
                onPress={() => router.push({ pathname: '/smolpub/editor', params: { id: item.id } })}
                onMenu={e => openMenu(e, item)}
            />
        );
    };

    const host = username ? `${username}.smol.pub` : 'Smol Pub';

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                large
                title={host}
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
                actions={[
                    ...(username ? [{ icon: 'web', label: 'Open journal', onPress: () => Linking.openURL(journalUrl(username)!) }] : []),
                    { icon: 'clipboard-arrow-down-outline', label: 'Import smolpub.sh file from clipboard', onPress: importFromClipboard },
                    { icon: 'cog-outline', label: 'Smol Pub settings', onPress: () => router.push('/smolpub/settings') },
                ]}
            />

            {smol.loaded && !smol.hasToken ? (
                <Pressable onPress={() => router.push('/smolpub/settings')} style={[styles.banner, { backgroundColor: theme.colors.tertiaryContainer }]}>
                    <MaterialCommunityIcons name="key-outline" size={20} color={theme.colors.onTertiaryContainer} />
                    <Text variant="bodyMedium" style={{ flex: 1, color: theme.colors.onTertiaryContainer }}>
                        Add your token to publish. You can write in the meantime.
                    </Text>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={theme.colors.onTertiaryContainer} />
                </Pressable>
            ) : null}

            <SearchField value={query} onChangeText={setQuery} placeholder="Search your journal" />

            <FlashList
                masonry
                numColumns={2}
                data={posts}
                extraData={publishingId}
                keyExtractor={p => p.id}
                renderItem={renderPost}
                contentContainerStyle={{ paddingHorizontal: 11, paddingBottom: 120 + insets.bottom }}
                ListEmptyComponent={
                    !smol.loaded ? <CardGridSkeleton /> : (
                        <View style={styles.empty}>
                            <MaterialCommunityIcons name="notebook-heart-outline" size={56} color={theme.colors.primary} />
                            <Text variant="titleLarge" style={{ fontWeight: '800', marginTop: 12, textAlign: 'center' }}>
                                {query ? 'Nothing matches' : 'Your journal on the small internet'}
                            </Text>
                            {!query ? (
                                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginTop: 6 }}>
                                    Write in gemtext. It&apos;s published to the Web, Gemini and Gopher at once.
                                </Text>
                            ) : null}
                        </View>
                    )
                }
            />

            <View style={[styles.fab, { bottom: 16 + insets.bottom }]}>
                <ExpressiveFab icon="plus" label="New Post" onPress={() => createPost()} />
            </View>

            <ItemMenu ref={menuRef} entriesFor={menuEntries} onSelect={onMenu} titleFor={p => p.slug || p.title || 'Untitled'} />
            <Portal>
                <ConfirmDialog
                    visible={!!removing}
                    destructive
                    title="Remove from device?"
                    message={
                        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                            <Em>{removing?.slug || removing?.title || 'This post'}</Em>
                            {removing?.publishedAt ? ' stays on smol.pub. Delete it there from smol.pub’s website.' : ' isn’t published, so it will be gone.'}
                        </Text>
                    }
                    confirmLabel="Remove"
                    onDismiss={() => setRemoving(null)}
                    onConfirm={() => { if (removing) removeSmolPost(removing.id); setRemoving(null); }}
                />
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    banner: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginBottom: 12, borderRadius: Shape.large, paddingHorizontal: 16, paddingVertical: 12 },
    empty: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 64 },
    fab: { position: 'absolute', right: 16 },
});
