import type { WithSpringConfig } from 'react-native-reanimated';

/**
 * Material 3 Expressive motion scheme, expressed as Reanimated springs.
 *
 * M3 Expressive specifies springs as (stiffness, dampingRatio). Reanimated
 * wants an absolute damping coefficient, so we convert:
 *   damping = dampingRatio * 2 * sqrt(stiffness * mass)
 *
 * "Spatial" springs move things (position, size, shape) and are allowed to
 * overshoot a little; "effects" springs animate colour/opacity and never
 * overshoot.
 * https://m3.material.io/styles/motion/overview/specs
 */
const spring = (stiffness: number, dampingRatio: number): WithSpringConfig => ({
    stiffness,
    damping: dampingRatio * 2 * Math.sqrt(stiffness),
    mass: 1,
});

export const ExpressiveMotion = {
    spatial: {
        fast: spring(800, 0.6),
        default: spring(380, 0.8),
        slow: spring(200, 0.8),
        /** Page/tab slides: settles in ~250ms with no visible bounce. */
        tabs: spring(1000, 0.95),
    },
    effects: {
        fast: spring(3800, 1),
        default: spring(1600, 1),
        slow: spring(800, 1),
    },
} as const;
