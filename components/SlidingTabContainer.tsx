import React, { startTransition, useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ExpressiveMotion } from '../constants/motion';

/**
 * Horizontally pages between its children.
 *
 * Pass `index` (a shared value) and set it in the tap handler: the slide then
 * starts on the UI thread immediately, without waiting for React to re-render
 * the (possibly heavy) tab contents. `selectedIndex` still works for simple use.
 *
 * Tabs mount in two steps: the visible tab first (so the screen opens fast),
 * then the rest shortly after, in a low-priority transition, so they're
 * already rendered by the time you switch to them.
 */
export default function SlidingTabContainer({ children, selectedIndex = 0, index, preloadDelay = 350 }: { children: React.ReactNode[]; selectedIndex?: number; index?: SharedValue<number>; preloadDelay?: number }) {
    const count = React.Children.count(children);
    const [visited, setVisited] = useState<ReadonlySet<number>>(() => new Set([selectedIndex]));
    if (!visited.has(selectedIndex)) setVisited(new Set(visited).add(selectedIndex));

    useEffect(() => {
        const timer = setTimeout(() => {
            startTransition(() => setVisited(new Set(Array.from({ length: count }, (_, i) => i))));
        }, preloadDelay);
        return () => clearTimeout(timer);
    }, [count, preloadDelay]);

    const { width } = useWindowDimensions();
    const own = useSharedValue(selectedIndex);
    const active = index ?? own;

    useEffect(() => {
        if (!index) own.set(selectedIndex);
    }, [selectedIndex, index, own]);

    const animatedStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: withSpring(-active.get() * width, ExpressiveMotion.spatial.tabs) }],
    }));
    return (
        <View style={{ flex: 1, overflow: 'hidden' }}>
            <Animated.View style={[{ flexDirection: 'row', flex: 1, width: width * count }, animatedStyle]}>
                {React.Children.map(children, (child, i) => (
                    <View key={i} style={{ width, flex: 1 }}>{visited.has(i) ? child : null}</View>
                ))}
            </Animated.View>
        </View>
    );
}
