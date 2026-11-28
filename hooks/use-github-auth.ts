import { exchangeCodeAsync, makeRedirectUri, useAuthRequest } from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { resetTokenCache } from '../lib/github';
import * as React from 'react';
import { Platform } from 'react-native';

WebBrowser.maybeCompleteAuthSession();

const discovery = {
    authorizationEndpoint: 'https://github.com/login/oauth/authorize',
    tokenEndpoint: 'https://github.com/login/oauth/access_token',
    revocationEndpoint: `https://github.com/settings/connections/applications`,
};

const TOKEN_KEY = 'github_access_token';

export function useGitHubAuth(clientId: string, clientSecret: string) {
    const [token, setToken] = React.useState<string | null>(null);
    const [isLoading, setIsLoading] = React.useState(true);
    const [error, setError] = React.useState<string | null>(null);
    const processedCodeRef = React.useRef<string | null>(null);

    // Installed app: flux://. Expo Go: exp://<dev server host>.
    // makeRedirectUri() can't be trusted in Expo Go on SDK 58: Expo Go reports
    // executionEnvironment 'bare', and on a tunnel (*.exp.direct) expo-linking
    // drops the host because app.json defines a custom scheme, so it returns
    // flux://, which Expo Go never receives. Build the Expo Go URI ourselves.
    const expoGoHost = isRunningInExpoGo() ? Constants.expoConfig?.hostUri : undefined;
    const redirectUri = expoGoHost ? `exp://${expoGoHost}` : makeRedirectUri();
    React.useEffect(() => {
        if (__DEV__) console.log(`[GitHub Auth] Expo Go: ${isRunningInExpoGo()}, redirect URI: ${redirectUri}`);
    }, [redirectUri]);

    const [request, response, promptAsync] = useAuthRequest(
        {
            clientId: clientId,
            scopes: ['repo', 'user'],
            redirectUri: redirectUri,
        },
        discovery
    );

    // Load token on mount
    React.useEffect(() => {
        async function loadToken() {
            try {
                const storedToken = await SecureStore.getItemAsync(TOKEN_KEY);
                if (storedToken) {
                    setToken(storedToken);
                }
            } catch (e) {
                console.error('[GitHub Auth] Failed to load token', e);
            } finally {
                setIsLoading(false);
            }
        }
        loadToken();
    }, []);

    const handleExchangeCode = React.useCallback(async (code: string) => {
        setIsLoading(true);
        setError(null);
        try {
            const tokenResponse = await exchangeCodeAsync(
                {
                    clientId: clientId,
                    clientSecret: clientSecret,
                    code: code,
                    redirectUri: redirectUri,
                    extraParams: {
                        code_verifier: request?.codeVerifier || '',
                    },
                },
                discovery
            );

            if (tokenResponse.accessToken) {
                await SecureStore.setItemAsync(TOKEN_KEY, tokenResponse.accessToken);
                resetTokenCache();
                setToken(tokenResponse.accessToken);
            } else {
                setError('No access token received from GitHub');
            }
        } catch (e: any) {
            console.error('[GitHub Auth] Exchange failed:', e);
            if (Platform.OS === 'web') {
                setError('GitHub CORS error: Token exchange only works on Android/iOS (Native).');
            } else {
                setError(e.message || 'Failed to exchange code');
            }
        } finally {
            setIsLoading(false);
        }
    }, [clientId, clientSecret, redirectUri, request?.codeVerifier]);

    React.useEffect(() => {
        if (response?.type === 'success') {
            const { code } = response.params;
            if (processedCodeRef.current !== code) {
                processedCodeRef.current = code;
                handleExchangeCode(code);
            }
        } else if (response?.type === 'error') {
            console.error('[GitHub Auth] Auth error:', response.error);
            setError(response.error?.message || 'Authentication failed');
        }
    }, [response, handleExchangeCode]);

    async function logout() {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
        resetTokenCache();
        setToken(null);
        processedCodeRef.current = null;
    }

    return {
        token,
        isLoading,
        error,
        login: () => promptAsync(),
        logout,
        request,
        redirectUri,
    };
}
