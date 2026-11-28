import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, IconButton, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Space } from '../constants/theme';

export type TopBarAction = {
    icon: string;
    /** Accessibility label; also the button text when `text` is set. */
    label: string;
    onPress: () => void;
    onLongPress?: () => void;
    /** Render as a pill button with this text (use for the screen's main action). */
    text?: string;
    /** 'filled' = primary pill, 'tonal' (default), 'danger' = error tint. */
    tone?: 'filled' | 'tonal' | 'danger';
    disabled?: boolean;
    loading?: boolean;
};

type Props = {
    title: string;
    subtitle?: string;
    onBack?: () => void;
    actions?: TopBarAction[];
    /** Custom trailing content (e.g. a menu anchor). */
    right?: React.ReactNode;
    /** Bigger headline for top-level screens. */
    large?: boolean;
};

/**
 * Material 3 Expressive top app bar: emphasized title with an optional status line,
 * a round tonal back button, round tonal icon actions and a filled pill for the main action.
 */
export default function TopBar({ title, subtitle, onBack, actions = [], right, large }: Props) {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    return (
        <View style={[styles.bar, { paddingTop: insets.top + Space.gap, backgroundColor: theme.colors.background }]}>
            {onBack ? (
                <IconButton icon="arrow-left" mode="contained-tonal" size={22} onPress={onBack} accessibilityLabel="Back" style={styles.back} />
            ) : null}
            <View style={[styles.titles, !onBack && { paddingLeft: Space.edge - BAR_X }]}>
                <Text variant={large ? 'headlineMedium' : 'titleLarge'} numberOfLines={1} style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                    {title}
                </Text>
                {subtitle ? (
                    <Text variant="labelMedium" numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>{subtitle}</Text>
                ) : null}
            </View>
            <View style={styles.actions}>
                {actions.map(a =>
                    a.text ? (
                        <Button
                            key={a.label}
                            icon={a.icon}
                            mode={a.tone === 'filled' ? 'contained' : 'contained-tonal'}
                            onPress={a.onPress}
                            onLongPress={a.onLongPress}
                            disabled={a.disabled}
                            loading={a.loading}
                            compact
                            style={styles.pill}
                            contentStyle={styles.pillContent}
                            labelStyle={styles.pillLabel}
                            accessibilityLabel={a.label}
                        >
                            {a.text}
                        </Button>
                    ) : (
                        <IconButton
                            key={a.label}
                            icon={a.icon}
                            mode="contained-tonal"
                            size={22}
                            onPress={a.onPress}
                            onLongPress={a.onLongPress}
                            disabled={a.disabled}
                            accessibilityLabel={a.label}
                            containerColor={a.tone === 'danger' ? theme.colors.errorContainer : undefined}
                            iconColor={a.tone === 'danger' ? theme.colors.onErrorContainer : undefined}
                            style={styles.iconAction}
                        />
                    ),
                )}
                {right}
            </View>
        </View>
    );
}

// Paper's IconButton has a built-in 6dp margin, so a 10dp bar inset puts buttons at exactly 16dp.
const BAR_X = Space.edge - 6;

const styles = StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: BAR_X, paddingBottom: Space.gap },
    back: {},
    titles: { flex: 1, paddingHorizontal: 6 },
    actions: { flexDirection: 'row', alignItems: 'center' },
    iconAction: {},
    pill: { borderRadius: 999, marginHorizontal: 6 },
    pillContent: { height: 40, paddingHorizontal: 4 },
    pillLabel: { fontWeight: '700', marginVertical: 0 },
});
