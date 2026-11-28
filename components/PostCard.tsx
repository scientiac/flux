import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { memo, useState } from 'react';
import { type GestureResponderEvent, StyleSheet, View } from 'react-native';
import { IconButton, Text, useTheme } from 'react-native-paper';
import { Shape } from '../constants/theme';
import { markImageFailed, useImageReady } from '../lib/image-status';
import type { Preview } from '../lib/post-preview';
import PressableScale from './expressive/PressableScale';
import { Bone } from './Skeleton';

type Props = {
    /** Shown on the card's top border, like an outlined text field's label. */
    label: string;
    /** null while the body is still downloading (skeleton lines are shown). */
    preview: Preview | null;
    image?: { uri: string; headers?: Record<string, string> };
    meta?: string;
    pending?: boolean;
    icon?: string;
    onPress: () => void;
    onMenu: (e: GestureResponderEvent) => void;
};

/**
 * Keep-style note card, M3 outlined card with the filename notched into the
 * top border. Fixed image ratio keeps masonry layout stable while images load.
 */
function PostCard({ label, preview, image: imageSource, meta, pending, icon, onPress, onMenu }: Props) {
    const theme = useTheme();
    // Only show the picture once it has actually loaded; a missing/broken image renders as no image.
    const [broken, setBroken] = useState(false);
    const ready = useImageReady(imageSource);
    const image = ready && !broken ? imageSource : undefined;
    return (
        <View style={styles.wrap}>
            <PressableScale
                onPress={onPress}
                onLongPress={onMenu}
                style={[styles.card, { borderColor: pending ? theme.colors.primary : theme.colors.outlineVariant }]}
            >
                {image ? (
                    <View style={styles.media}>
                        <Image
                            source={image}
                            style={styles.image}
                            contentFit="cover"
                            cachePolicy="disk"
                            autoplay
                            transition={120}
                            recyclingKey={image.uri}
                            onError={() => { markImageFailed(image.uri); setBroken(true); }}
                        />
                    </View>
                ) : null}
                {/* Title: its own lightly tinted block. */}
                {preview?.title ? (
                    <View style={[styles.titleBlock, { backgroundColor: theme.colors.elevation.level1 }, !image && styles.topInset]}>
                        <Text variant="titleSmall" numberOfLines={2} style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                            {preview.title}
                        </Text>
                    </View>
                ) : null}
                {/* Content on the plain card surface. */}
                <View style={[styles.body, !image && !preview?.title && styles.topInset]}>
                    {preview === null ? (
                        <View style={{ gap: 7 }}>
                            <Bone width="85%" height={12} />
                            <Bone width="95%" height={10} />
                            <Bone width="60%" height={10} />
                        </View>
                    ) : preview.text ? (
                        <Text variant="bodySmall" numberOfLines={image ? 4 : 8} style={{ color: theme.colors.onSurfaceVariant, lineHeight: 18 }}>
                            {preview.text}
                        </Text>
                    ) : icon && !preview.title ? (
                        <MaterialCommunityIcons name={icon as any} size={28} color={theme.colors.outline} />
                    ) : (
                        <Text variant="bodySmall" style={{ color: theme.colors.outline, fontStyle: 'italic' }}>Empty</Text>
                    )}
                </View>
                {/* Actions: tinted footer strip, divided by a hairline. */}
                <View style={[styles.footer, { backgroundColor: theme.colors.elevation.level2, borderTopColor: theme.colors.outlineVariant }]}>
                    <Text variant="labelSmall" numberOfLines={1} style={{ flex: 1, color: pending ? theme.colors.primary : theme.colors.onSurfaceVariant }}>
                        {pending ? 'Syncing…' : meta}
                    </Text>
                    <IconButton icon="dots-vertical" size={18} onPress={onMenu} style={styles.dots} accessibilityLabel={`More for ${label}`} />
                </View>
            </PressableScale>
            <View pointerEvents="none" style={[styles.label, { backgroundColor: theme.colors.background }]}>
                <Text variant="labelMedium" numberOfLines={1} style={{ color: pending ? theme.colors.primary : theme.colors.onSurfaceVariant }}>
                    {label}
                </Text>
            </View>
        </View>
    );
}

export default memo(PostCard);

/** Folder tile for the top of the posts grid: tonal, compact. */
export const FolderChip = memo(function FolderChip({ name, onPress, onMenu }: { name: string; onPress: () => void; onMenu: (e: GestureResponderEvent) => void }) {
    const theme = useTheme();
    return (
        <PressableScale onPress={onPress} onLongPress={onMenu} style={[styles.chip, { backgroundColor: theme.colors.secondaryContainer }]}>
            <View style={styles.chipInner}>
                <MaterialCommunityIcons name="folder" size={20} color={theme.colors.onSecondaryContainer} />
                <Text variant="labelLarge" numberOfLines={1} style={{ color: theme.colors.onSecondaryContainer, flexShrink: 1 }}>{name}</Text>
            </View>
        </PressableScale>
    );
});

const styles = StyleSheet.create({
    wrap: { paddingTop: 9, marginHorizontal: 5, marginBottom: 8 },
    card: { borderWidth: 1, borderRadius: Shape.large, overflow: 'hidden' },
    media: { paddingTop: 14, paddingHorizontal: 8, paddingBottom: 8 },
    image: { aspectRatio: 4 / 3, borderRadius: Shape.medium },
    topInset: { paddingTop: 18 },
    titleBlock: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 },
    body: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 },
    footer: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 2, borderTopWidth: StyleSheet.hairlineWidth },
    dots: { margin: 0 },
    label: { position: 'absolute', top: 0, left: 16, maxWidth: '78%', paddingHorizontal: 5 },
    chip: { borderRadius: Shape.medium, marginHorizontal: 4, marginBottom: 8, overflow: 'hidden' },
    chipInner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, maxWidth: 220 },
});
