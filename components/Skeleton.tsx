import React, { createContext, useContext, useEffect } from 'react';
import { type DimensionValue, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { Surface, useTheme } from 'react-native-paper';
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Shape } from '../constants/theme';

/**
 * Skeletons that mirror the real layouts (same card radius, paddings, icon
 * sizes and line heights), so content replaces them without any jump.
 * A single shared pulse drives every bone inside one <Skeleton>.
 */

const Pulse = createContext<SharedValue<number> | null>(null);

function Skeleton({ children }: { children: React.ReactNode }) {
    const pulse = useSharedValue(0);
    useEffect(() => {
        pulse.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true));
    }, [pulse]);
    return <Pulse.Provider value={pulse}>{children}</Pulse.Provider>;
}

export function Bone({ width, height, radius = 6, style }: { width: DimensionValue; height: number; radius?: number; style?: ViewStyle }) {
    const theme = useTheme();
    const pulse = useContext(Pulse);
    const animated = useAnimatedStyle(() => ({ opacity: 0.1 + (pulse ? pulse.get() : 0) * 0.12 }));
    return <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: theme.colors.onSurfaceVariant }, animated, style]} />;
}

// Deterministic "random" widths so skeletons don't reshuffle on re-render.
const TITLE_WIDTHS: DimensionValue[] = ['62%', '48%', '74%', '55%', '68%', '42%', '58%', '71%'];
const META_WIDTHS: DimensionValue[] = ['28%', '36%', '22%', '32%'];

/** Matches a post/folder/draft row on the dashboard and rows in Advanced files. */
export function RowSkeleton({ count = 8, withMeta = true, inset = 0 }: { count?: number; withMeta?: boolean; inset?: number }) {
    const theme = useTheme();
    return (
        <Skeleton>
            <View>
                {Array.from({ length: count }).map((_, i) => (
                    <Surface key={i} elevation={1} style={[styles.row, { marginHorizontal: inset, backgroundColor: theme.colors.surface }]}>
                        <Bone width={24} height={24} radius={6} style={{ marginRight: 16 }} />
                        <View style={{ flex: 1, justifyContent: 'center' }}>
                            <Bone width={TITLE_WIDTHS[i % TITLE_WIDTHS.length]} height={16} />
                            {withMeta && <Bone width={META_WIDTHS[i % META_WIDTHS.length]} height={10} style={{ marginTop: 10 }} />}
                        </View>
                        <Bone width={4} height={16} radius={2} style={{ marginHorizontal: 18 }} />
                    </Surface>
                ))}
            </View>
        </Skeleton>
    );
}

/** Matches the two-column asset masonry: varying tile heights plus the filename strip. */
export function AssetGridSkeleton({ count = 8 }: { count?: number }) {
    const theme = useTheme();
    const { width } = useWindowDimensions();
    const tile = (width - 16 * 2 - 12) / 2;
    const ratios = [1.15, 0.8, 1.35, 0.95, 0.75, 1.25, 1, 0.85];
    const column = (offset: number) => (
        <View style={{ width: tile }}>
            {Array.from({ length: Math.ceil(count / 2) }).map((_, i) => (
                <View key={i} style={[styles.tile, { backgroundColor: theme.colors.surfaceVariant }]}>
                    <Bone width="100%" height={tile * ratios[(i * 2 + offset) % ratios.length]} radius={0} />
                    <View style={{ backgroundColor: theme.colors.surface, padding: 6, alignItems: 'center' }}>
                        <Bone width="60%" height={9} />
                    </View>
                </View>
            ))}
        </View>
    );
    return (
        <Skeleton>
            <View style={styles.grid}>
                {column(0)}
                {column(1)}
            </View>
        </Skeleton>
    );
}

/** Matches a repository row on "Add a site". */
export function RepoRowSkeleton({ count = 9 }: { count?: number }) {
    const theme = useTheme();
    return (
        <Skeleton>
            <View>
                {Array.from({ length: count }).map((_, i) => (
                    <View key={i} style={[styles.repoRow, { backgroundColor: theme.colors.elevation.level1 }]}>
                        <Bone width={24} height={24} radius={12} style={{ marginRight: 16 }} />
                        <View style={{ flex: 1 }}>
                            <Bone width={TITLE_WIDTHS[(i + 3) % TITLE_WIDTHS.length]} height={15} />
                            <Bone width={META_WIDTHS[i % META_WIDTHS.length]} height={11} style={{ marginTop: 8 }} />
                        </View>
                        <Bone width={18} height={18} radius={9} style={{ marginLeft: 16 }} />
                    </View>
                ))}
            </View>
        </Skeleton>
    );
}

/** Matches the editor: same side margins, top padding and 28px line rhythm, front matter first. */
export function EditorSkeleton() {
    const lines: (DimensionValue | null)[] = ['18%', '46%', '34%', '18%', null, '96%', '88%', '93%', '61%', null, '94%', '90%', '97%', '84%', '45%', null, '92%', '72%'];
    return (
        <Skeleton>
            <View style={{ paddingHorizontal: 28, paddingTop: 24 + 5 }}>
                {lines.map((w, i) => (w ? <Bone key={i} width={w} height={18} style={{ marginBottom: 10 }} /> : <View key={i} style={{ height: 28 }} />))}
            </View>
        </Skeleton>
    );
}

/** Matches the masonry of post/draft cards (outlined card, notched filename, preview lines). */
export function CardGridSkeleton({ count = 8 }: { count?: number }) {
    const theme = useTheme();
    const heights = [150, 96, 124, 180, 110, 140, 92, 160];
    const column = (offset: number) => (
        <View style={{ flex: 1 }}>
            {Array.from({ length: Math.ceil(count / 2) }).map((_, i) => {
                const h = heights[(i * 2 + offset) % heights.length];
                return (
                    <View key={i} style={{ paddingTop: 9, marginHorizontal: 5, marginBottom: 8 }}>
                        <View style={{ height: h, borderRadius: Shape.large, borderWidth: 1, borderColor: theme.colors.outlineVariant, padding: 12, paddingTop: 18, gap: 8 }}>
                            <Bone width="80%" height={12} />
                            <Bone width="95%" height={10} />
                            <Bone width="70%" height={10} />
                        </View>
                        <View style={{ position: 'absolute', top: 2, left: 16, paddingHorizontal: 5, backgroundColor: theme.colors.background }}>
                            <Bone width={64 + ((i + offset) % 3) * 18} height={12} />
                        </View>
                    </View>
                );
            })}
        </View>
    );
    return (
        <Skeleton>
            <View style={{ flexDirection: 'row', paddingHorizontal: 11 }}>
                {column(0)}
                {column(1)}
            </View>
        </Skeleton>
    );
}

const styles = StyleSheet.create({
    row: { borderRadius: 16, marginVertical: 4, paddingVertical: 20, paddingLeft: 16, flexDirection: 'row', alignItems: 'center' },
    tile: { borderRadius: 16, overflow: 'hidden', marginVertical: 6 },
    grid: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8 },
    repoRow: { borderRadius: Shape.large, marginVertical: 4, marginHorizontal: 16, padding: 16, flexDirection: 'row', alignItems: 'center' },
});
