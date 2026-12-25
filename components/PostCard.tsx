import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo, useState } from 'react';
import { type GestureResponderEvent, StyleSheet, View } from 'react-native';
import { IconButton, Text, useTheme } from 'react-native-paper';
import { Shape } from '../constants/theme';
import { MONO } from '../src/sftp/fonts';
import { previewable } from '../lib/image-cache';
import RemoteImage from './RemoteImage';
import type { Preview } from '../lib/post-preview';
import PressableScale from './expressive/PressableScale';
import { Bone } from './Skeleton';

type Props = {
    /** Shown on the card's top border, like an outlined text field's label. */
    label: string;
    /** null while the body is still downloading (skeleton lines are shown). */
    preview: Preview | null;
    image?: { uri: string; headers?: Record<string, string> };
    /** The image's path as written in the post (blob URLs don't carry a filename). */
    imageName?: string;
    meta?: string;
    /** Show the footer text in the accent colour (e.g. "Unpublished draft"). */
    metaAccent?: boolean;
    pending?: boolean;
    icon?: string;
    mono?: boolean;
    onPress: () => void;
    onMenu: (e: GestureResponderEvent) => void;
};

/**
 * Keep-style note card, M3 outlined card with the filename notched into the
 * top border. Fixed image ratio keeps masonry layout stable while images load.
 */
function PostCard({ label, preview, image: imageSource, imageName, meta, metaAccent, pending, icon, mono, onPress, onMenu }: Props) {
    const theme = useTheme();
    // Only things that can't be previewed (a video/PDF link, an external URL that keeps failing)
    // are left out; repo images show a loader in their slot until they arrive.
    const kind = imageSource ? previewable(imageName || imageSource.uri) : 'no';
    const [gaveUp, setGaveUp] = useState(false);
    const image = imageSource && kind !== 'no' && !gaveUp ? imageSource : undefined;

    // Keep-style colour: a tonal container picked from the filename, so a card keeps its colour.
    const tones = [
        { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
        { bg: theme.colors.tertiaryContainer, fg: theme.colors.onTertiaryContainer },
        { bg: theme.colors.secondaryContainer, fg: theme.colors.onSecondaryContainer },
        { bg: theme.colors.elevation.level3, fg: theme.colors.onSurface },
    ];
    const tone = tones[toneIndex(label, tones.length)];
    // Sections are a light shade over the card colour (works on every tone, light or dark).
    const shade = theme.dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.045)';
    const shadeStrong = theme.dark ? 'rgba(255,255,255,0.11)' : 'rgba(0,0,0,0.075)';
    return (
        <View style={styles.wrap}>
            <PressableScale
                onPress={onPress}
                onLongPress={onMenu}
                style={[styles.card, { backgroundColor: tone.bg, borderColor: pending ? theme.colors.primary : theme.colors.outlineVariant }]}
            >
                {image ? (
                    <View style={styles.media}>
                        <RemoteImage source={image} name={imageName} style={styles.image} aspectRatio={4 / 3} onGiveUp={() => setGaveUp(true)} />
                    </View>
                ) : null}
                {/* Title: its own lightly tinted block. */}
                {preview?.title ? (
                    <View style={[styles.titleBlock, { backgroundColor: shade }, !image && styles.topInset]}>
                        <Text variant="titleSmall" numberOfLines={2} style={{ fontWeight: '700', color: tone.fg }}>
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
                        <Text
                            variant="bodySmall"
                            numberOfLines={image ? 4 : 8}
                            style={[
                                { color: tone.fg, opacity: 0.82, lineHeight: 18 },
                                mono && { fontFamily: MONO, fontSize: 11, lineHeight: Math.floor(11 * 1.31), letterSpacing: 0, includeFontPadding: false },
                            ]}
                        >
                            {preview.text}
                        </Text>
                    ) : icon && !preview.title ? (
                        <MaterialCommunityIcons name={icon as any} size={28} color={tone.fg} style={{ opacity: 0.6 }} />
                    ) : (
                        <Text variant="bodySmall" style={{ color: tone.fg, opacity: 0.6, fontStyle: 'italic' }}>Empty</Text>
                    )}
                </View>
                {/* Actions: tinted footer strip, divided by a hairline. */}
                <View style={[styles.footer, { backgroundColor: shadeStrong, borderTopColor: shadeStrong }]}>
                    <Text variant="labelSmall" numberOfLines={1} style={{ flex: 1, color: pending || metaAccent ? theme.colors.primary : tone.fg, opacity: pending || metaAccent ? 1 : 0.75, fontWeight: metaAccent ? '700' : undefined }}>
                        {pending ? 'Syncing…' : meta}
                    </Text>
                    <IconButton icon="dots-vertical" size={18} iconColor={tone.fg} onPress={onMenu} style={styles.dots} accessibilityLabel={`More for ${label}`} />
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

function toneIndex(key: string, count: number) {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return Math.abs(h) % count;
}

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
    image: { borderRadius: Shape.medium },
    topInset: { paddingTop: 18 },
    titleBlock: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 },
    body: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 },
    footer: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 2, borderTopWidth: StyleSheet.hairlineWidth },
    dots: { margin: 0 },
    label: { position: 'absolute', top: 0, left: 16, maxWidth: '78%', paddingHorizontal: 5 },
    chip: { borderRadius: Shape.medium, marginHorizontal: 4, marginBottom: 8, overflow: 'hidden' },
    chipInner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, maxWidth: 220 },
});
