import type { Material3Scheme } from '@pchmn/expo-material3-theme';
import { configureFonts, MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

/**
 * Material 3 Expressive on top of react-native-paper 5.
 *
 * Paper 5 implements baseline M3, so the expressive layer is applied here:
 *  - Shape: a larger base roundness. Paper derives component corners from it
 *    (FAB = 4x, buttons/segmented = 5x, dialogs = 7x), which lands FABs on the
 *    expressive 20dp "large" corner and keeps buttons fully pill shaped.
 *  - Type: the "emphasized" type scale. Expressive keeps baseline sizes but
 *    raises weights on display/headline/title/label roles for hierarchy.
 *  - Colour: Material You dynamic colour from the wallpaper (Android 12+).
 *  - Motion: springs live in constants/motion.ts.
 */
export const EXPRESSIVE_ROUNDNESS = 5;

/** Layout rhythm for screen chrome: edge inset and the gap between stacked top elements. */
export const Space = { edge: 16, gap: 12 } as const;

/** Corner radii from the M3 Expressive shape scale, for hand-built surfaces. */
export const Shape = {
    small: 8,
    medium: 12,
    large: 16,
    largeIncreased: 20,
    extraLarge: 28,
    extraLargeIncreased: 32,
    full: 999,
} as const;

const emphasizedFonts = configureFonts({
    config: {
        displayLarge: { fontWeight: '500' },
        displayMedium: { fontWeight: '500' },
        displaySmall: { fontWeight: '500' },
        headlineLarge: { fontWeight: '600' },
        headlineMedium: { fontWeight: '600' },
        headlineSmall: { fontWeight: '600' },
        titleLarge: { fontWeight: '600' },
        titleMedium: { fontWeight: '700' },
        titleSmall: { fontWeight: '700' },
        labelLarge: { fontWeight: '700' },
        labelMedium: { fontWeight: '700' },
    },
});

export function buildExpressiveTheme(isDark: boolean, dynamic: { light: Material3Scheme; dark: Material3Scheme }): MD3Theme {
    const base = isDark ? MD3DarkTheme : MD3LightTheme;
    return {
        ...base,
        roundness: EXPRESSIVE_ROUNDNESS,
        fonts: emphasizedFonts,
        colors: { ...base.colors, ...(isDark ? dynamic.dark : dynamic.light) },
    };
}
