import React, { memo, useEffect } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { Portal, Surface, Text, useTheme } from 'react-native-paper';
import Animated, {
    runOnJS,
    useAnimatedStyle,
    useSharedValue,
    withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExpressiveMotion } from '../constants/motion';
import { Shape } from '../constants/theme';

interface AppToastProps {
    visible: boolean;
    message: string;
    type?: 'success' | 'error' | 'info';
    onDismiss: () => void;
    duration?: number;
}

const HIDDEN_Y = -120;

const AppToast = ({ visible, message, type = 'info', onDismiss, duration = 3000 }: AppToastProps) => {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const translateY = useSharedValue(HIDDEN_Y);
    const scale = useSharedValue(0.9);
    const opacity = useSharedValue(0);

    // Using primaryContainer for more visibility while respecting Material You
    const backgroundColor = type === 'error' ? theme.colors.errorContainer : theme.colors.primaryContainer;
    const textColor = type === 'error' ? theme.colors.onErrorContainer : theme.colors.onPrimaryContainer;

    useEffect(() => {
        // Only the auto-dismiss path notifies the parent; hiding because the
        // parent already set visible=false must not call back into it.
        const hide = (notify: boolean) => {
            translateY.value = withSpring(HIDDEN_Y, ExpressiveMotion.spatial.fast);
            scale.value = withSpring(0.9, ExpressiveMotion.spatial.fast);
            opacity.value = withSpring(0, ExpressiveMotion.effects.fast, (finished) => {
                if (finished && notify) runOnJS(onDismiss)();
            });
        };

        if (!visible) {
            hide(false);
            return;
        }

        // Expressive spatial spring: drops in with a small, physical overshoot.
        translateY.value = withSpring(insets.top + (Platform.OS === 'ios' ? 0 : 10), ExpressiveMotion.spatial.default);
        scale.value = withSpring(1, ExpressiveMotion.spatial.default);
        opacity.value = withSpring(1, ExpressiveMotion.effects.default);

        const timer = setTimeout(() => hide(true), duration);
        return () => clearTimeout(timer);
    }, [visible, message, insets.top, duration, onDismiss, translateY, scale, opacity]);

    const animatedStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: translateY.value }, { scale: scale.value }],
        opacity: opacity.value,
        display: opacity.value < 0.01 && translateY.value <= HIDDEN_Y + 1 ? 'none' : 'flex',
    }));

    return (
        <Portal>
            <Animated.View pointerEvents="none" style={[styles.container, animatedStyle]}>
                <Surface elevation={3} style={[styles.surface, { backgroundColor }]}>
                    <View style={styles.content}>
                        <Image
                            source={require('../assets/images/icon.png')}
                            style={styles.icon}
                            resizeMode="contain"
                        />
                        <Text style={[styles.text, { color: textColor }]} variant="labelLarge">
                            {message}
                        </Text>
                    </View>
                </Surface>
            </Animated.View>
        </Portal>
    );
};

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        alignItems: 'center',
        paddingHorizontal: 16,
    },
    surface: {
        borderRadius: Shape.full,
        paddingHorizontal: 20,
        paddingVertical: 14,
        maxWidth: '95%',
        alignSelf: 'center',
    },
    content: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    icon: {
        width: 20,
        height: 20,
        borderRadius: 6,
        marginRight: 10,
    },
    text: {
        textAlign: 'center',
    },
});

export default memo(AppToast);
