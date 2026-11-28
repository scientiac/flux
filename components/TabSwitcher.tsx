import React, { memo, useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { SegmentedButtons, useTheme } from 'react-native-paper';
import { Shape } from '../constants/theme';

type Button = { value: string; label: string; icon?: string };

/**
 * Segmented tabs that highlight the tapped tab immediately, even while the
 * parent is still re-rendering for the new tab (it updates in a transition).
 */
function TabSwitcher({ value, buttons, onChange, style }: { value: string; buttons: Button[]; onChange: (value: string) => void; style?: StyleProp<ViewStyle> }) {
    // The tab tapped while `value` was still `from`; once the parent catches up (or moves on), `value` wins.
    const [pending, setPending] = useState<{ from: string; to: string } | null>(null);
    const shown = pending && pending.from === value ? pending.to : value;
    const theme = useTheme();
    return (
        <SegmentedButtons
            // Same outline as the post cards: thin outlineVariant border, 16dp corners
            // (Paper derives segment corners as 5 × roundness).
            theme={{ roundness: Shape.large / 5, colors: { outline: theme.colors.outlineVariant } }}
            value={shown}
            onValueChange={(next: string) => {
                if (next === shown) return;
                setPending({ from: value, to: next });
                onChange(next);
            }}
            buttons={buttons}
            style={style}
        />
    );
}

export default memo(TabSwitcher);
