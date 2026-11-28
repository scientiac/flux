import { type StyleProp, type ViewStyle } from 'react-native';
import { ActivityIndicator, useTheme } from 'react-native-paper';

/** Fallback for non-Android platforms; Android uses LoadingIndicator.android.tsx. */
export default function ExpressiveLoadingIndicator({ style }: { contained?: boolean; style?: StyleProp<ViewStyle> }) {
    const theme = useTheme();
    return <ActivityIndicator color={theme.colors.primary} style={style} />;
}
