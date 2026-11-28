import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Shape } from '../../constants/theme';
import PressableScale from './PressableScale';

/**
 * M3 Expressive extended FAB: large (64dp), primary-container tone, 24dp corners, bold label.
 * Squishes with a spring on press; icon + label crossfade when they change.
 */
export default function ExpressiveFab({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
    const theme = useTheme();
    return (
        <PressableScale
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={[styles.fab, { backgroundColor: theme.colors.primaryContainer, shadowColor: theme.colors.shadow }]}
        >
            <Animated.View key={label} entering={FadeIn.duration(180)} exiting={FadeOut.duration(90)} style={styles.inner}>
                <View style={[styles.iconWrap, { backgroundColor: theme.colors.primary }]}>
                    <MaterialCommunityIcons name={icon as any} size={22} color={theme.colors.onPrimary} />
                </View>
                <Text variant="titleMedium" style={{ color: theme.colors.onPrimaryContainer, fontWeight: '800', letterSpacing: 0.2 }}>{label}</Text>
            </Animated.View>
        </PressableScale>
    );
}

const styles = StyleSheet.create({
    fab: { height: 64, borderRadius: Shape.extraLarge - 4, overflow: 'hidden', elevation: 6 },
    inner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingRight: 24 },
    iconWrap: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
