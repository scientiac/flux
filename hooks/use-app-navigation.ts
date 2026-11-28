import { useNavigation, useRouter } from 'expo-router';
import { useCallback } from 'react';

/**
 * Screen hierarchy (each level slides in going deeper, slides out going back):
 *
 *   index (sites) ─┬─ files (dashboard) ─┬─ editor/[path]
 *                  │                     ├─ config (settings)
 *                  │                     └─ advanced-files ── editor/[path]
 *                  ├─ add-repo ── config (new site)
 *                  └─ advanced-files
 *
 * The sites list is the home screen (always shown at launch) and stays at the
 * bottom of the stack, so "back" from the dashboard is a real pop.
 */
export function useAppNavigation() {
    const router = useRouter();
    const navigation = useNavigation<any>();

    /** Go into a site's dashboard, leaving exactly [sites, dashboard] in the stack (forward animation). */
    const openDashboard = useCallback(() => {
        const state = navigation.getState();
        const root = state.routes[0]?.name === 'index' ? state.routes[0] : { name: 'index' };
        // Expo Router's navigator only accepts a *complete* state for RESET (key, routeNames,
        // routeKeySeq, stale: false); routes without a key get one minted by the router.
        navigation.reset({ ...state, stale: false, index: 1, routes: [root, { name: 'files' }] });
    }, [navigation]);

    /** Back out to the sites list from anywhere (back animation). */
    const backToSites = useCallback(() => {
        if (router.canDismiss()) router.dismissAll();
        else router.replace('/');
    }, [router]);

    return { openDashboard, backToSites };
}
