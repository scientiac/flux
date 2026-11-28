import { View } from 'react-native';
import { IconButton, useTheme } from 'react-native-paper';
import type { FloatingToolbarProps } from './FloatingToolbar.types';

/** Fallback for non-Android platforms; Android uses FloatingToolbar.android.tsx. */
export default function FloatingToolbar({ actions, style }: FloatingToolbarProps) {
    const theme = useTheme();
    return (
        <View style={[{ flexDirection: 'row', borderRadius: 999, padding: 4, backgroundColor: theme.colors.primaryContainer, elevation: 3 }, style]}>
            {actions.map(a => (
                <IconButton key={a.key} icon={a.fallbackIcon} iconColor={theme.colors.onPrimaryContainer} accessibilityLabel={a.label} onPress={a.onPress} />
            ))}
        </View>
    );
}
