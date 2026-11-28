import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ExpressiveMotion } from '../../constants/motion';

/** Squishes slightly on touch with an expressive spring: immediate, physical feedback. */
export default function PressableScale({ style, children, onLongPress, ...props }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
    const scale = useSharedValue(1);
    const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
    return (
        <Animated.View style={[animated, style]}>
            <Pressable
                {...props}
                onPressIn={() => scale.set(withSpring(0.96, ExpressiveMotion.spatial.fast))}
                onPressOut={() => scale.set(withSpring(1, ExpressiveMotion.spatial.fast))}
                onLongPress={onLongPress ? (e) => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onLongPress(e); } : undefined}
                android_ripple={{ foreground: true, borderless: false, color: 'rgba(128,128,128,0.12)' }}
            >
                {children}
            </Pressable>
        </Animated.View>
    );
}
