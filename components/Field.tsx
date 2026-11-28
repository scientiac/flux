import React, { forwardRef } from 'react';
import { StyleSheet, type TextInput as RNTextInput } from 'react-native';
import { TextInput, useTheme } from 'react-native-paper';
import { Shape } from '../constants/theme';

type Props = React.ComponentProps<typeof TextInput> & {
    /**
     * What the field sits on, so the floating label's notch matches it:
     * 'dialog' (default) for popups, 'screen' for fields placed directly on a page.
     */
    surface?: 'dialog' | 'screen';
};

/**
 * Material 3 outlined text field with a medium (12dp) corner, used for every
 * input in the app so popups and settings share one consistent look.
 */
const FieldBase = forwardRef<RNTextInput, Props>(function Field({ style, outlineStyle, surface = 'dialog', ...props }, ref) {
    const theme = useTheme();
    // Drop legacy flat-field tints: an outlined field shows its surface through.
    const { backgroundColor: _ignored, ...rest } = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
    const notch = surface === 'dialog' ? theme.colors.elevation.level3 : theme.colors.background;
    return (
        <TextInput
            ref={ref as any}
            {...props}
            mode="outlined"
            outlineColor={theme.colors.outlineVariant}
            activeOutlineColor={theme.colors.primary}
            outlineStyle={[{ borderRadius: Shape.medium, borderWidth: 1 }, outlineStyle]}
            style={[{ backgroundColor: notch }, rest]}
        />
    );
});

const Field = Object.assign(FieldBase, { Affix: TextInput.Affix, Icon: TextInput.Icon });
export default Field;
