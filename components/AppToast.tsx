import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo, useEffect } from 'react';
import { Keyboard, Pressable, StyleSheet } from 'react-native';
import { Portal, Text, useTheme } from 'react-native-paper';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExpressiveMotion } from '../constants/motion';
import { Shape, Space } from '../constants/theme';

interface AppToastProps {
    visible: boolean;
    message: string;
    type?: 'success' | 'error' | 'info';
    onDismiss: () => void;
    duration?: number;
}

const HIDE_DROP = 96;

/**
 * Snackbar at the bottom of the screen (above the keyboard when it's open), in the
 * theme's tonal colours (dark in dark mode) with a leading status icon; errors use
 * the error container.
 * Springs up into place, slides back down; tap to dismiss.
 */
const AppToast = ({ visible, message, type = 'info', onDismiss, duration = 3200 }: AppToastProps) => {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const lift = useSharedValue(0); // keyboard height while open
    const drop = useSharedValue(HIDE_DROP); // 0 = shown
    const scale = useSharedValue(0.94);
    const opacity = useSharedValue(0);

    // Ride above the keyboard.
    useEffect(() => {
        const show = Keyboard.addListener('keyboardDidShow', e => lift.set(withSpring(e.endCoordinates.height, ExpressiveMotion.spatial.tabs)));
        const hide = Keyboard.addListener('keyboardDidHide', () => lift.set(withSpring(0, ExpressiveMotion.spatial.tabs)));
        return () => { show.remove(); hide.remove(); };
    }, [lift]);

    useEffect(() => {
        // Only the auto-dismiss path notifies the parent; hiding because the
        // parent already set visible=false must not call back into it.
        const hideToast = (notify: boolean) => {
            drop.set(withSpring(HIDE_DROP, ExpressiveMotion.spatial.tabs));
            scale.set(withSpring(0.94, ExpressiveMotion.spatial.tabs));
            opacity.set(withSpring(0, ExpressiveMotion.effects.fast, finished => {
                if (finished && notify) runOnJS(onDismiss)();
            }));
        };

        if (!visible) {
            hideToast(false);
            return;
        }

        drop.set(withSpring(0, ExpressiveMotion.spatial.default));
        scale.set(withSpring(1, ExpressiveMotion.spatial.default));
        opacity.set(withSpring(1, ExpressiveMotion.effects.default));

        const timer = setTimeout(() => hideToast(true), duration);
        return () => clearTimeout(timer);
    }, [visible, message, duration, onDismiss, drop, scale, opacity]);

    const restingBottom = insets.bottom + Space.edge;
    const animatedStyle = useAnimatedStyle(() => {
        const kb = lift.get();
        const bottom = kb > 0 ? kb + Space.gap : restingBottom;
        return {
            transform: [{ translateY: -bottom + drop.get() }, { scale: scale.get() }],
            opacity: opacity.get(),
        };
    });

    const isError = type === 'error';
    // Tonal colours that follow the theme (dark in dark mode), like the rest of the app.
    const bg = isError ? theme.colors.errorContainer : theme.colors.secondaryContainer;
    const fg = isError ? theme.colors.onErrorContainer : theme.colors.onSecondaryContainer;
    const iconColor = isError ? theme.colors.error : theme.colors.primary;
    const border = isError ? theme.colors.error : theme.colors.outlineVariant;
    const icon = isError ? 'alert-circle' : type === 'success' ? 'check-circle' : 'information';

    return (
        <Portal>
            <Animated.View pointerEvents={visible ? 'box-none' : 'none'} style={[styles.container, animatedStyle]}>
                <Pressable
                    onPress={onDismiss}
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    style={[styles.snackbar, { backgroundColor: bg, borderColor: border, shadowColor: theme.colors.shadow }]}
                >
                    <MaterialCommunityIcons name={icon} size={22} color={iconColor} />
                    <Text variant="bodyMedium" style={[styles.text, { color: fg }]} numberOfLines={3}>
                        {message}
                    </Text>
                </Pressable>
            </Animated.View>
        </Portal>
    );
};

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: Space.edge,
        zIndex: 9999,
    },
    snackbar: {
        minHeight: 52,
        borderRadius: Shape.large,
        paddingHorizontal: 16,
        paddingVertical: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderWidth: StyleSheet.hairlineWidth,
        elevation: 6,
    },
    text: { flex: 1, fontWeight: '500' },
});

export default memo(AppToast);
