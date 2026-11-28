import { Image } from 'expo-image';
import { useEffect, useState } from 'react';

/**
 * Whether an image is loaded into the cache and displayable. Cards only show
 * an image once this is true, so a slow or broken image never leaves an empty
 * box: the card simply renders as if the post had no picture.
 */
type Status = 'ok' | 'fail';
const status = new Map<string, Status>();
const inflight = new Map<string, Promise<Status>>();

function load(uri: string, headers?: Record<string, string>): Promise<Status> {
    let p = inflight.get(uri);
    if (!p) {
        p = Image.prefetch(uri, { cachePolicy: 'disk', headers })
            .then(ok => (ok ? 'ok' : 'fail') as Status)
            .catch(() => 'fail' as Status)
            .then(s => {
                status.set(uri, s);
                inflight.delete(uri);
                return s;
            });
        inflight.set(uri, p);
    }
    return p;
}

/** Mark an image as broken (e.g. the view reported an error after all). */
export function markImageFailed(uri: string) {
    status.set(uri, 'fail');
}

export function useImageReady(source?: { uri: string; headers?: Record<string, string> }): boolean {
    const uri = source?.uri;
    const [, rerender] = useState(0);
    useEffect(() => {
        if (!uri || status.has(uri)) return;
        let alive = true;
        load(uri, source?.headers).then(() => alive && rerender(n => n + 1));
        return () => { alive = false; };
        // headers only matter for the first load of a given uri
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [uri]);
    return !!uri && status.get(uri) === 'ok';
}

export function isImageFailed(source?: { uri: string }) {
    return !!source?.uri && status.get(source.uri) === 'fail';
}
