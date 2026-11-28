import type { StyleProp, ViewStyle } from 'react-native';

export type ToolbarAction = {
    key: string;
    /** Material Symbols vector drawable, e.g. require('@/assets/symbols/add_link.xml'). */
    symbol: number;
    /** MaterialCommunityIcons name used by the non-Android fallback. */
    fallbackIcon: string;
    label: string;
    onPress: () => void;
};

export type FloatingToolbarProps = { actions: ToolbarAction[]; style?: StyleProp<ViewStyle> };
