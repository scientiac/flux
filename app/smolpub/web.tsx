import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { WebView as RNWebView, type WebViewNavigation } from 'react-native-webview';

// react-native-webview's class typings resolve every prop to `never` under React 19.3's types;
// describe the props we use so this file stays type-checked.
type WebViewHandle = { goBack: () => void; reload: () => void };
type WebViewProps = {
    ref?: React.Ref<WebViewHandle>;
    source: { uri: string; headers?: Record<string, string> };
    injectedJavaScriptBeforeContentLoaded?: string;
    onNavigationStateChange?: (nav: WebViewNavigation) => void;
    onLoadStart?: () => void;
    onLoadEnd?: () => void;
    onError?: () => void;
    onShouldStartLoadWithRequest?: (req: { url: string }) => boolean;
    setSupportMultipleWindows?: boolean;
    javaScriptEnabled?: boolean;
    domStorageEnabled?: boolean;
    allowsBackForwardNavigationGestures?: boolean;
    style?: object;
};
const WebView = RNWebView as unknown as React.ComponentType<WebViewProps>;
import ExpressiveLoadingIndicator from '../../components/expressive/LoadingIndicator';
import TopBar from '../../components/TopBar';
import { Shape } from '../../constants/theme';
import { getSmolToken, SMOLPUB_HOST, useSmolPub } from '../../lib/smolpub';

/**
 * smol.pub's own website inside Flux, signed in with your token (smol.pub's login
 * cookie is the same token the CLI uses). Everything the site offers works exactly
 * as smol.pub built it: Files & image uploads, Pages, Theme/CSS, header & footer,
 * domain, export. Only smol.pub and your journal open here; other links go to the
 * system browser / Gemini app.
 */
export default function SmolPubWeb() {
    const theme = useTheme();
    const router = useRouter();
    const { path } = useLocalSearchParams<{ path?: string }>();
    const smol = useSmolPub();
    const webRef = useRef<WebViewHandle>(null);
    const [token, setToken] = useState<string | null | undefined>(undefined);
    const [canGoBack, setCanGoBack] = useState(false);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [current, setCurrent] = useState('');

    useEffect(() => { getSmolToken().then(t => setToken(t?.trim() || null)); }, []);

    // Back walks the site's history first, then leaves.
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (canGoBack) webRef.current?.goBack();
            else if (router.canGoBack()) router.back();
            else router.replace('/smolpub');
            return true;
        });
        return () => sub.remove();
    }, [canGoBack, router]);

    const domain = smol.profile.domain;
    const isOurs = (url: string) => {
        try {
            const host = new URL(url).hostname.toLowerCase();
            return host === 'smol.pub' || host.endsWith('.smol.pub') || (!!domain && (host === domain || host.endsWith('.' + domain)));
        } catch {
            return false;
        }
    };

    if (token === undefined) {
        return <View style={[styles.container, { backgroundColor: theme.colors.background }]}><TopBar title="smol.pub" onBack={() => router.back()} /></View>;
    }

    const start = `${SMOLPUB_HOST}/${(path ?? '').replace(/^\/+/, '')}`;
    // First request carries the cookie as a header; the script keeps it for every page after.
    const cookieScript = token
        ? `(function(){try{if(/(^|\\.)smol\\.pub$/.test(location.hostname)){var t=${JSON.stringify(token)};` +
          `if(document.cookie.indexOf('smolpub='+t)===-1){document.cookie='smolpub='+t+'; path=/; max-age=31536000; secure; samesite=lax';}}}catch(e){}})();true;`
        : 'true;';

    const onNav = (nav: WebViewNavigation) => {
        setCanGoBack(nav.canGoBack);
        try { setCurrent(new URL(nav.url).pathname); } catch { setCurrent(''); }
    };

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar
                title="smol.pub"
                subtitle={current && current !== '/' ? current : token ? 'Signed in with your token' : 'Log in to manage your journal'}
                onBack={() => router.back()}
                actions={[
                    { icon: 'refresh', label: 'Reload', onPress: () => { setFailed(false); webRef.current?.reload(); } },
                    { icon: 'open-in-new', label: 'Open in browser', onPress: () => Linking.openURL(current ? `${SMOLPUB_HOST}${current}` : SMOLPUB_HOST) },
                ]}
            />
            <View style={[styles.frame, { borderColor: theme.colors.outlineVariant }]}>
                {failed ? (
                    <View style={styles.center}>
                        <MaterialCommunityIcons name="wifi-off" size={40} color={theme.colors.onSurfaceVariant} />
                        <Text variant="titleMedium" style={{ marginTop: 12, fontWeight: '700' }}>Couldn&apos;t reach smol.pub</Text>
                        <Button mode="contained-tonal" style={{ marginTop: 16, borderRadius: Shape.full }} onPress={() => { setFailed(false); webRef.current?.reload(); }}>Try again</Button>
                    </View>
                ) : (
                    <WebView
                        ref={webRef}
                        source={token ? { uri: start, headers: { Cookie: `smolpub=${token}` } } : { uri: start }}
                        injectedJavaScriptBeforeContentLoaded={cookieScript}
                        onNavigationStateChange={onNav}
                        onLoadStart={() => setLoading(true)}
                        onLoadEnd={() => setLoading(false)}
                        onError={() => { setLoading(false); setFailed(true); }}
                        onShouldStartLoadWithRequest={req => {
                            const url = req.url;
                            if (url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:')) return true;
                            if (/^https?:/i.test(url) && isOurs(url)) return true;
                            // Everything else (other sites, gemini://, gopher://, mailto:) opens outside.
                            Linking.openURL(url).catch(() => {});
                            return false;
                        }}
                        setSupportMultipleWindows={false}
                        javaScriptEnabled
                        domStorageEnabled
                        allowsBackForwardNavigationGestures
                        style={{ backgroundColor: theme.colors.background }}
                    />
                )}
                {loading && !failed ? (
                    <View pointerEvents="none" style={styles.loader}>
                        <ExpressiveLoadingIndicator contained />
                    </View>
                ) : null}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    frame: { flex: 1, marginHorizontal: 12, marginBottom: 12, borderRadius: Shape.large, borderWidth: 1, overflow: 'hidden' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
    loader: { position: 'absolute', top: 16, alignSelf: 'center' },
});
