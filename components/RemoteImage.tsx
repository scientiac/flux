import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { useTheme } from 'react-native-paper';
import { cachedImage, downloadImage, evictImage, needsAuthDownload } from '../lib/image-cache';
import ExpressiveLoadingIndicator from './expressive/LoadingIndicator';

type Props = {
    source?: { uri: string; headers?: Record<string, string> };
    /** Original filename, used for the cache file's extension (helps format detection). */
    name?: string;
    style?: StyleProp<ViewStyle>;
    aspectRatio?: number;
    contentFit?: 'cover' | 'contain';
    /** Real width/height ratio once known. */
    onAspect?: (aspect: number) => void;
    /** External links only: stop after this many failures and call onGiveUp. Repo images retry forever. */
    giveUpAfter?: number;
    onGiveUp?: () => void;
};

const backoff = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);

/**
 * Image with a loading indicator in its own slot until it's actually showing.
 * Repo images are downloaded with auth into a local cache; failures retry with
 * backoff, so every displayable image appears eventually. GIF/WebP animate.
 */
function RemoteImageInner({ source, name, style, aspectRatio, contentFit = 'cover', onAspect, giveUpAfter = 4, onGiveUp }: Props) {
    const theme = useTheme();
    const auth = !!source && needsAuthDownload(source.uri);
    const [fileUri, setFileUri] = useState(() => (source && auth ? cachedImage(source.uri, name) : null));
    const [attempt, setAttempt] = useState(0);
    const [loaded, setLoaded] = useState(false);

    // Repo images: download (or re-download after a failure) into the local cache.
    useEffect(() => {
        if (!source || !auth || fileUri) return;
        let alive = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        downloadImage(source.uri, source.headers, name)
            .then(uri => alive && setFileUri(uri))
            .catch(() => {
                if (alive) timer = setTimeout(() => alive && setAttempt(a => a + 1), backoff(attempt));
            });
        return () => { alive = false; clearTimeout(timer); };
        // `source` is rebuilt by parents every render; the URL is what matters.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [source?.uri, auth, fileUri, attempt, name]);

    const uri = auth ? fileUri : source?.uri;

    const onError = () => {
        setLoaded(false);
        if (auth && source) {
            // The cached file didn't decode: drop it and fetch again.
            evictImage(source.uri, name);
            setTimeout(() => { setFileUri(null); setAttempt(a => a + 1); }, backoff(attempt));
            return;
        }
        if (attempt + 1 >= giveUpAfter) onGiveUp?.();
        else setTimeout(() => setAttempt(a => a + 1), backoff(attempt));
    };

    return (
        <View style={[styles.frame, { backgroundColor: theme.colors.surfaceVariant }, aspectRatio ? { aspectRatio } : null, style]}>
            {uri ? (
                <Image
                    key={`${uri}#${attempt}`}
                    source={{ uri }}
                    style={StyleSheet.absoluteFill}
                    contentFit={contentFit}
                    cachePolicy={auth ? 'memory' : 'memory-disk'}
                    autoplay
                    transition={180}
                    onLoad={e => {
                        setLoaded(true);
                        const { width, height } = e.source;
                        if (width && height) onAspect?.(width / height);
                    }}
                    onError={onError}
                />
            ) : null}
            {!loaded ? (
                <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
                    <ExpressiveLoadingIndicator />
                </View>
            ) : null}
        </View>
    );
}

/** Re-keyed per source so recycled list cells never show a previous item's state. */
export default function RemoteImage(props: Props) {
    return <RemoteImageInner key={props.source?.uri ?? 'none'} {...props} />;
}

const styles = StyleSheet.create({
    frame: { overflow: 'hidden' },
    center: { alignItems: 'center', justifyContent: 'center' },
});
