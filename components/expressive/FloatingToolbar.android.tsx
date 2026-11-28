import { HorizontalFloatingToolbar, Host, Icon, IconButton } from '@expo/ui/jetpack-compose';
import { View } from 'react-native';
import type { FloatingToolbarProps } from './FloatingToolbar.types';

/** M3 Expressive floating toolbar (vibrant), rendered natively by Jetpack Compose. */
export default function FloatingToolbar({ actions, style }: FloatingToolbarProps) {
    return (
        <View style={style} pointerEvents="box-none">
            <Host matchContents>
                <HorizontalFloatingToolbar variant="vibrant">
                    {actions.map(a => (
                        <IconButton key={a.key} onClick={a.onPress}>
                            <Icon source={a.symbol} contentDescription={a.label} />
                        </IconButton>
                    ))}
                </HorizontalFloatingToolbar>
            </Host>
        </View>
    );
}
