import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { forwardRef, memo, useEffect, useImperativeHandle, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Portal, Text, useTheme } from 'react-native-paper';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExpressiveMotion } from '../constants/motion';
import { Shape, Space } from '../constants/theme';

export type MenuEntry = { key: string; title: string; icon: string; destructive?: boolean; tone?: 'primary' | 'secondary' | 'tertiary' };
export type ItemMenuHandle<C> = { open: (anchor: { x: number; y: number }, context: C) => void };

type Props<C> = {
    entriesFor: (context: C) => MenuEntry[];
    onSelect: (key: string, context: C) => void;
    /** Small header naming the item the menu is for. */
    titleFor?: (context: C) => string | undefined;
};

const WIDTH = 236;
const ROW = 52;

/**
 * Expressive context menu. Owns its own state, so opening it re-renders only the
 * menu (instant), never the screen behind it. Opens beside the touch point,
 * flips upward near the bottom edge, springs open from the nearest corner.
 */
function ItemMenuInner<C>({ entriesFor, onSelect, titleFor }: Props<C>, ref: React.Ref<ItemMenuHandle<C>>) {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { width: screenW, height: screenH } = useWindowDimensions();
    const [state, setState] = useState<{ anchor: { x: number; y: number }; context: C } | null>(null);
    const progress = useSharedValue(0);

    useImperativeHandle(ref, () => ({
        open: (anchor, context) => {
            setState({ anchor, context });
            progress.set(0);
            progress.set(withSpring(1, ExpressiveMotion.spatial.fast));
        },
    }), [progress]);

    const close = (after?: () => void) => {
        progress.set(withTiming(0, { duration: 120 }, finished => {
            if (finished) runOnJS(setState)(null);
        }));
        after?.();
    };

    useEffect(() => {
        if (!state) return;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
        return () => sub.remove();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state]);

    const animated = useAnimatedStyle(() => ({
        opacity: Math.min(1, progress.get() * 1.6),
        transform: [{ scale: 0.86 + 0.14 * progress.get() }],
    }));
    const scrim = useAnimatedStyle(() => ({ opacity: progress.get() }));

    if (!state) return null;

    const entries = entriesFor(state.context);
    // One tonal colour for actions (an entry can opt into another via `tone`); delete stays red.
    const palette = {
        primary: [theme.colors.primaryContainer, theme.colors.onPrimaryContainer, theme.colors.primary],
        tertiary: [theme.colors.tertiaryContainer, theme.colors.onTertiaryContainer, theme.colors.tertiary],
        secondary: [theme.colors.secondaryContainer, theme.colors.onSecondaryContainer, theme.colors.secondary],
    } as const;
    const rotation = ['secondary'] as const;
    let n = 0;
    const toneOf = (e: MenuEntry) =>
        e.destructive ? [theme.colors.errorContainer, theme.colors.onErrorContainer, theme.colors.error] : palette[e.tone ?? rotation[n++ % rotation.length]];
    const title = titleFor?.(state.context);
    const hasDestructive = entries.some(e => e.destructive);
    const height = (title ? 40 : 8) + entries.length * ROW + (hasDestructive ? 9 : 0) + 8;

    // Place beside the finger, inside the screen; flip up when there's no room below.
    const left = Math.max(Space.edge, Math.min(state.anchor.x - WIDTH + 28, screenW - WIDTH - Space.edge));
    const roomBelow = screenH - insets.bottom - Space.edge - state.anchor.y;
    const openUp = roomBelow < height + 8;
    const top = openUp ? Math.max(insets.top + Space.edge, state.anchor.y - height - 8) : state.anchor.y + 8;
    const originX = state.anchor.x - left > WIDTH / 2 ? 'right' : 'left';

    return (
        <Portal>
            <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrim]}>
                <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="Close menu" />
            </Animated.View>
            <Animated.View
                style={[
                    styles.card,
                    { top, left, backgroundColor: theme.colors.elevation.level3, shadowColor: theme.colors.shadow, transformOrigin: `${openUp ? 'bottom' : 'top'} ${originX}` },
                    animated,
                ]}
            >
                {title ? (
                    <Text variant="labelMedium" numberOfLines={1} style={[styles.header, { color: theme.colors.onSurfaceVariant }]}>{title}</Text>
                ) : <View style={{ height: 8 }} />}
                {entries.map(e => {
                    const [bubble, onBubble, accent] = toneOf(e);
                    return (
                    <React.Fragment key={e.key}>
                        {e.destructive ? <View style={[styles.divider, { backgroundColor: theme.colors.outlineVariant }]} /> : null}
                        <Pressable
                            onPress={() => {
                                const ctx = state.context;
                                close(() => onSelect(e.key, ctx));
                            }}
                            android_ripple={{ color: bubble }}
                            style={styles.row}
                            accessibilityRole="menuitem"
                        >
                            <View style={[styles.iconBubble, { backgroundColor: bubble }]}>
                                <MaterialCommunityIcons name={e.icon as any} size={20} color={onBubble} />
                            </View>
                            <Text variant="labelLarge" style={{ color: e.destructive ? accent : theme.colors.onSurface, fontWeight: '600', fontSize: 15 }}>
                                {e.title}
                            </Text>
                        </Pressable>
                    </React.Fragment>
                    );
                })}
                <View style={{ height: 8 }} />
            </Animated.View>
        </Portal>
    );
}

const ItemMenu = memo(forwardRef(ItemMenuInner)) as <C>(props: Props<C> & { ref?: React.Ref<ItemMenuHandle<C>> }) => React.ReactElement | null;
export default ItemMenu;

const styles = StyleSheet.create({
    scrim: { backgroundColor: 'rgba(0,0,0,0.12)' },
    card: { position: 'absolute', width: WIDTH, borderRadius: Shape.extraLarge - 4, overflow: 'hidden', elevation: 8 },
    header: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 8 },
    row: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14 },
    iconBubble: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 14, marginVertical: 4 },
});
