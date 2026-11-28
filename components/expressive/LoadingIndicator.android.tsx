import { ContainedLoadingIndicator, Host, LoadingIndicator } from '@expo/ui/jetpack-compose';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { useTheme } from 'react-native-paper';

/** M3 Expressive shape-morphing loader, rendered natively by Jetpack Compose. */
export default function ExpressiveLoadingIndicator({ contained = false, style }: { contained?: boolean; style?: StyleProp<ViewStyle> }) {
    const theme = useTheme();
    return (
        <View style={[{ alignItems: 'center', justifyContent: 'center' }, style]}>
            <Host matchContents>
                {contained ? (
                    <ContainedLoadingIndicator color={theme.colors.onPrimaryContainer} containerColor={theme.colors.primaryContainer} />
                ) : (
                    <LoadingIndicator color={theme.colors.primary} />
                )}
            </Host>
        </View>
    );
}
