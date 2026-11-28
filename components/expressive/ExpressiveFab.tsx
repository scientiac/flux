import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useTheme } from 'react-native-paper';
import Animated, { Easing, FadeIn, LinearTransition, ZoomIn } from 'react-native-reanimated';
import { Shape } from '../../constants/theme';
import PressableScale from './PressableScale';

// Width morph between labels: a soft spring with no visible overshoot.
const morph = LinearTransition.springify().damping(22).stiffness(260);

/**
 * M3 Expressive extended FAB: large (72dp), primary-container tone, 28dp corners.
 * Switching label/icon morphs the width with a spring; the new icon pops in and
 * the new label fades in (nothing overlaps or jumps).
 */
export default function ExpressiveFab({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
    const theme = useTheme();
    return (
        <PressableScale
            layout={morph}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={[styles.fab, { backgroundColor: theme.colors.primaryContainer, shadowColor: theme.colors.shadow }]}
        >
            <Animated.View layout={morph} style={styles.inner}>
                <Animated.View
                    key={icon}
                    entering={ZoomIn.springify().damping(14).stiffness(240)}
                    style={[styles.iconWrap, { backgroundColor: theme.colors.primary }]}
                >
                    <MaterialCommunityIcons name={icon as any} size={26} color={theme.colors.onPrimary} />
                </Animated.View>
                <Animated.Text
                    key={label}
                    entering={FadeIn.duration(220).easing(Easing.out(Easing.cubic))}
                    numberOfLines={1}
                    style={[theme.fonts.titleLarge, styles.label, { color: theme.colors.onPrimaryContainer }]}
                >
                    {label}
                </Animated.Text>
            </Animated.View>
        </PressableScale>
    );
}

const styles = StyleSheet.create({
    fab: { height: 72, borderRadius: Shape.extraLarge, overflow: 'hidden', elevation: 6, alignSelf: 'flex-end' },
    inner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 14, paddingRight: 28 },
    iconWrap: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
    label: { fontWeight: '800', letterSpacing: 0.2 },
});
