import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { memo, useState } from 'react';
import { type GestureResponderEvent, StyleSheet, View } from 'react-native';
import { IconButton, Modal, Portal, Text, useTheme } from 'react-native-paper';
import { Shape } from '../constants/theme';
import { markImageFailed, isImageFailed } from '../lib/image-status';
import PressableScale from './expressive/PressableScale';

export type AssetSource = { uri: string; headers?: Record<string, string> };

const ext = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'heic', 'heif']);
export const isImageAsset = (name: string) => IMAGE_EXT.has(ext(name));

function badgeFor(name: string) {
    const e = ext(name);
    if (e === 'gif') return 'GIF';
    if (e === 'svg') return 'SVG';
    if (['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi'].includes(e)) return 'VIDEO';
    return null;
}

export function assetIcon(name: string) {
    const e = ext(name);
    if (['mp4', 'm4v', 'mov', 'avi', 'wmv', 'flv', 'mkv', 'webm'].includes(e)) return 'movie-open-play-outline';
    if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'].includes(e)) return 'music-note-outline';
    if (e === 'pdf') return 'file-pdf-box';
    if (['doc', 'docx', 'odt'].includes(e)) return 'file-word-outline';
    if (['xls', 'xlsx', 'csv', 'ods'].includes(e)) return 'file-excel-outline';
    if (['ppt', 'pptx', 'odp'].includes(e)) return 'file-powerpoint-outline';
    if (['zip', 'rar', '7z', 'gz', 'tar'].includes(e)) return 'folder-zip-outline';
    if (['ttf', 'otf', 'woff', 'woff2'].includes(e)) return 'format-font';
    return 'file-outline';
}

export const formatBytes = (bytes?: number) => {
    if (!bytes) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${parseFloat((bytes / 1024 ** i).toFixed(i ? 1 : 0))} ${units[i]}`;
};

// Remember each image's real proportions so the masonry doesn't reshuffle on revisit.
const aspects = new Map<string, number>();

type Props = {
    name: string;
    /** Stable key for this file version (blob sha). */
    cacheKey: string;
    source?: AssetSource;
    size?: number;
    pending?: boolean;
    onPress: () => void;
    onMenu: (e: GestureResponderEvent) => void;
};

/** Image-first asset card, same outlined + notched-label language as post cards. */
function AssetCard({ name, cacheKey, source, size, pending, onPress, onMenu }: Props) {
    const theme = useTheme();
    const [aspect, setAspect] = useState(() => aspects.get(cacheKey) ?? 1);
    const [broken, setBroken] = useState(false);
    // An image that can't load falls back to the file-type tile instead of an empty box.
    const image = source && isImageAsset(name) && !broken && !isImageFailed(source);
    const badge = badgeFor(name);

    return (
        <View style={styles.wrap}>
            <PressableScale onPress={onPress} onLongPress={onMenu} style={[styles.card, { borderColor: pending ? theme.colors.primary : theme.colors.outlineVariant }]}>
                <View style={styles.media}>
                    {image ? (
                        <Image
                            source={source}
                            style={[styles.image, { aspectRatio: aspect, backgroundColor: theme.colors.surfaceVariant }]}
                            contentFit="cover"
                            cachePolicy="disk"
                            autoplay
                            transition={150}
                            recyclingKey={cacheKey}
                            onError={() => { markImageFailed(source!.uri); setBroken(true); }}
                            onLoad={e => {
                                const { width, height } = e.source;
                                if (!width || !height) return;
                                // Clamp extreme panoramas/strips so tiles stay readable.
                                const a = Math.min(2, Math.max(0.6, width / height));
                                aspects.set(cacheKey, a);
                                if (Math.abs(a - aspect) > 0.01) setAspect(a);
                            }}
                        />
                    ) : (
                        <View style={[styles.image, styles.placeholder, { aspectRatio: 1, backgroundColor: theme.colors.secondaryContainer }]}>
                            <MaterialCommunityIcons name={assetIcon(name) as any} size={44} color={theme.colors.onSecondaryContainer} />
                        </View>
                    )}
                    {badge ? (
                        <View style={[styles.badge, { backgroundColor: theme.colors.inverseSurface }]}>
                            <Text variant="labelSmall" style={{ color: theme.colors.inverseOnSurface, fontWeight: '700', letterSpacing: 0.6 }}>{badge}</Text>
                        </View>
                    ) : null}
                </View>
                <View style={[styles.footer, { backgroundColor: theme.colors.elevation.level2, borderTopColor: theme.colors.outlineVariant }]}>
                    <Text variant="labelSmall" numberOfLines={1} style={{ flex: 1, color: pending ? theme.colors.primary : theme.colors.onSurfaceVariant }}>
                        {pending ? 'Uploading…' : formatBytes(size)}
                    </Text>
                    <IconButton icon="dots-vertical" size={18} onPress={onMenu} style={{ margin: 0 }} accessibilityLabel={`More for ${name}`} />
                </View>
            </PressableScale>
            <View pointerEvents="none" style={[styles.label, { backgroundColor: theme.colors.background }]}>
                <Text variant="labelMedium" numberOfLines={1} style={{ color: pending ? theme.colors.primary : theme.colors.onSurfaceVariant }}>{name}</Text>
            </View>
        </View>
    );
}

export default memo(AssetCard);

/** Full-screen look at an asset (GIFs animate). */
export function AssetViewer({ asset, onDismiss }: { asset: { name: string; size?: number; source?: AssetSource } | null; onDismiss: () => void }) {
    const theme = useTheme();
    return (
        <Portal>
            <Modal visible={!!asset} onDismiss={onDismiss} contentContainerStyle={[styles.viewer, { backgroundColor: theme.colors.elevation.level3 }]}>
                {asset ? (
                    <>
                        {asset.source && isImageAsset(asset.name) ? (
                            <Image source={asset.source} style={styles.viewerImage} contentFit="contain" cachePolicy="disk" autoplay />
                        ) : (
                            <View style={[styles.viewerImage, styles.placeholder]}>
                                <MaterialCommunityIcons name={assetIcon(asset.name) as any} size={72} color={theme.colors.onSurfaceVariant} />
                            </View>
                        )}
                        <View style={styles.viewerBar}>
                            <View style={{ flex: 1 }}>
                                <Text variant="titleSmall" numberOfLines={1} style={{ fontWeight: '700' }}>{asset.name}</Text>
                                {asset.size ? <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>{formatBytes(asset.size)}</Text> : null}
                            </View>
                            <IconButton icon="close" mode="contained-tonal" onPress={onDismiss} accessibilityLabel="Close" />
                        </View>
                    </>
                ) : null}
            </Modal>
        </Portal>
    );
}

const styles = StyleSheet.create({
    wrap: { paddingTop: 9, marginHorizontal: 5, marginBottom: 8 },
    card: { borderWidth: 1, borderRadius: Shape.large, overflow: 'hidden' },
    media: { paddingTop: 14, paddingHorizontal: 8, paddingBottom: 8 },
    image: { width: '100%', borderRadius: Shape.medium, overflow: 'hidden' },
    placeholder: { alignItems: 'center', justifyContent: 'center' },
    badge: { position: 'absolute', top: 20, left: 14, borderRadius: Shape.small, paddingHorizontal: 6, paddingVertical: 2, opacity: 0.88 },
    footer: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 2, borderTopWidth: StyleSheet.hairlineWidth },
    label: { position: 'absolute', top: 0, left: 16, maxWidth: '78%', paddingHorizontal: 5 },
    viewer: { marginHorizontal: 16, borderRadius: Shape.extraLarge, overflow: 'hidden' },
    viewerImage: { width: '100%', aspectRatio: 1, backgroundColor: 'transparent' },
    viewerBar: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, paddingVertical: 8 },
});
