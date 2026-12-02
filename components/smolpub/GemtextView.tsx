import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { Shape } from '../../constants/theme';
import { isImageLink, parseGemtext, resolveGemLink } from '../../lib/smolpub';
import RemoteImage from '../RemoteImage';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** Renders gemtext (text/gemini) the way smol.pub shows it on the web. */
function GemtextView({ source, username, domain }: { source: string; username?: string; domain?: string }) {
    const theme = useTheme();
    const lines = useMemo(() => parseGemtext(source), [source]);

    return (
        <View>
            {lines.map((l, i) => {
                switch (l.type) {
                    case 'h1':
                        return <Text key={i} variant="headlineSmall" style={[styles.h, { color: theme.colors.primary, fontWeight: '800' }]}>{l.text}</Text>;
                    case 'h2':
                        return <Text key={i} variant="titleLarge" style={[styles.h, { color: theme.colors.primary, fontWeight: '700' }]}>{l.text}</Text>;
                    case 'h3':
                        return <Text key={i} variant="titleMedium" style={[styles.h, { color: theme.colors.primary, fontWeight: '700' }]}>{l.text}</Text>;
                    case 'item':
                        return (
                            <View key={i} style={styles.item}>
                                <Text style={[styles.body, { color: theme.colors.primary }]}>•</Text>
                                <Text style={[styles.body, { flex: 1, color: theme.colors.onSurface }]}>{l.text}</Text>
                            </View>
                        );
                    case 'quote':
                        return (
                            <View key={i} style={[styles.quote, { borderLeftColor: theme.colors.primary, backgroundColor: theme.colors.elevation.level1 }]}>
                                <Text style={[styles.body, { fontStyle: 'italic', color: theme.colors.onSurfaceVariant }]}>{l.text}</Text>
                            </View>
                        );
                    case 'pre':
                        return (
                            <View key={i} style={[styles.pre, { backgroundColor: theme.colors.elevation.level2, borderColor: theme.colors.outlineVariant }]}>
                                <Text style={[styles.preText, { color: theme.colors.onSurface }]} selectable>{l.text}</Text>
                            </View>
                        );
                    case 'link':
                        return <GemLink key={i} url={l.url} label={l.label} username={username} domain={domain} />;
                    case 'blank':
                        return <View key={i} style={{ height: 10 }} />;
                    default:
                        return <Text key={i} style={[styles.body, { color: theme.colors.onSurface }]} selectable>{l.text}</Text>;
                }
            })}
        </View>
    );
}

function GemLink({ url, label, username, domain }: { url: string; label: string; username?: string; domain?: string }) {
    const theme = useTheme();
    const [imageFailed, setImageFailed] = useState(false);
    const href = resolveGemLink(url, username, domain);
    const scheme = href.split(':')[0].toLowerCase();

    // Like smol.pub's web view: links to images are shown as images.
    if (isImageLink(href) && (scheme === 'https' || scheme === 'http') && !imageFailed) {
        return (
            <View style={styles.figure}>
                <RemoteImage source={{ uri: href }} style={{ width: '100%', borderRadius: Shape.medium }} aspectRatio={4 / 3} contentFit="contain" onGiveUp={() => setImageFailed(true)} />
                {label ? <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, fontStyle: 'italic', marginTop: 6 }}>{label}</Text> : null}
            </View>
        );
    }

    const icon = scheme === 'gemini' ? 'rocket-launch-outline' : scheme === 'gopher' ? 'console-line' : scheme === 'mailto' ? 'email-outline' : 'link-variant';
    return (
        <Pressable
            onPress={() => Linking.openURL(href).catch(() => { /* no app for gemini:// etc */ })}
            style={({ pressed }) => [styles.link, { backgroundColor: pressed ? theme.colors.secondaryContainer : 'transparent' }]}
            accessibilityRole="link"
        >
            <MaterialCommunityIcons name={icon as any} size={18} color={theme.colors.primary} style={{ marginTop: 3 }} />
            <Text style={[styles.body, { flex: 1, color: theme.colors.primary, textDecorationLine: 'underline' }]}>{label || url}</Text>
        </Pressable>
    );
}

export default memo(GemtextView);

const styles = StyleSheet.create({
    h: { marginTop: 14, marginBottom: 6 },
    body: { fontSize: 16, lineHeight: 26 },
    item: { flexDirection: 'row', gap: 10, paddingLeft: 4 },
    quote: { borderLeftWidth: 4, borderRadius: 4, paddingLeft: 12, paddingVertical: 6, marginVertical: 6 },
    pre: { borderWidth: StyleSheet.hairlineWidth, borderRadius: Shape.medium, padding: 12, marginVertical: 8 },
    preText: { fontFamily: mono, fontSize: 13, lineHeight: 19 },
    link: { flexDirection: 'row', gap: 8, borderRadius: Shape.small, paddingHorizontal: 4, paddingVertical: 2, marginVertical: 2 },
    figure: { marginVertical: 10 },
});
