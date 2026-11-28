import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Searchbar, useTheme } from 'react-native-paper';
import { Shape, Space } from '../constants/theme';

/** Material 3 search bar: full pill on a tinted container, clear button when there's text. */
export default function SearchField({ value, onChangeText, placeholder, style }: { value: string; onChangeText: (t: string) => void; placeholder: string; style?: ViewStyle }) {
    const theme = useTheme();
    return (
        <View style={[styles.wrap, style]}>
            <Searchbar
                value={value}
                onChangeText={onChangeText}
                placeholder={placeholder}
                elevation={0}
                icon="magnify"
                iconColor={theme.colors.onSurfaceVariant}
                placeholderTextColor={theme.colors.onSurfaceVariant}
                selectionColor={theme.colors.primary}
                style={[styles.bar, { backgroundColor: theme.colors.elevation.level3 }]}
                inputStyle={styles.input}
                autoCorrect={false}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { paddingHorizontal: Space.edge, paddingBottom: Space.gap },
    bar: { height: 52, borderRadius: Shape.full },
    input: { minHeight: 0, fontSize: 16, alignSelf: 'center' },
});
