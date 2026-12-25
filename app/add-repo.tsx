import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Avatar, List, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import TopBar from '../components/TopBar';
import SearchField from '../components/SearchField';
import { RepoRowSkeleton } from '../components/Skeleton';
import { Shape } from '../constants/theme';
import { useAppContext } from '../context/AppContext';
import { useRepoList } from '../hooks/use-repo-list';

/** Every repository the user can access, for adding a new site to Flux. */
export default function AddRepo() {
    const theme = useTheme();
    const router = useRouter();
    const { config } = useAppContext();
    const { repos, isFetching, refreshRepos, openRepo } = useRepoList();
    const [query, setQuery] = useState('');

    // Show the cached list instantly, refresh it in the background.
    useEffect(() => {
        refreshRepos();
    }, [refreshRepos]);

    const filtered = useMemo(() => {
        const q = query.toLowerCase();
        return (repos || []).filter(r => r.full_name.toLowerCase().includes(q));
    }, [repos, query]);

    const renderItem = useCallback(({ item }: { item: any }) => {
        const configured = !!config.repoConfigs?.[item.full_name];
        return (
            <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]}>
                <TouchableRipple
                    borderless
                    style={styles.ripple}
                    onPress={() => openRepo(item.full_name)}
                    onLongPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        router.push(`/advanced-files?repo=${item.full_name}`);
                    }}
                >
                    <List.Item
                        title={item.name}
                        titleStyle={{ fontWeight: '600' }}
                        description={item.description || item.owner?.login}
                        descriptionNumberOfLines={1}
                        left={props => <List.Icon {...props} icon={item.private ? 'lock-outline' : 'earth'} color={theme.colors.primary} />}
                        right={props => configured
                            ? <List.Icon {...props} icon="check-circle" color={theme.colors.primary} />
                            : <List.Icon {...props} icon="plus" color={theme.colors.outline} />}
                    />
                </TouchableRipple>
            </Surface>
        );
    }, [config.repoConfigs, theme, openRepo, router]);

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <TopBar title="Add a site" subtitle="Pick the repository that holds your site" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />

            <SearchField value={query} onChangeText={setQuery} placeholder="Search your repositories" />

            <FlatList
                data={filtered}
                keyExtractor={item => String(item.id)}
                renderItem={renderItem}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 32 }}
                refreshControl={<RefreshControl refreshing={isFetching && repos.length > 0} onRefresh={refreshRepos} colors={[theme.colors.primary]} progressBackgroundColor={theme.colors.surface} />}
                ListHeaderComponent={
                    <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.secondaryContainer, marginBottom: 12 }]}>
                        <TouchableRipple borderless style={styles.ripple} onPress={() => router.push('/sftp-setup')}>
                            <List.Item
                                title="Add SFTP / Pubnix Server"
                                titleStyle={{ fontWeight: '700', color: theme.colors.onSecondaryContainer }}
                                description="Edit Gemini, Gopher, Spartan, .plan, and text files over SSH"
                                descriptionStyle={{ color: theme.colors.onSecondaryContainer, opacity: 0.78 }}
                                left={props => <List.Icon {...props} icon="server-plus" color={theme.colors.onSecondaryContainer} />}
                                right={props => <List.Icon {...props} icon="chevron-right" color={theme.colors.onSecondaryContainer} />}
                            />
                        </TouchableRipple>
                    </Surface>
                }
                ListEmptyComponent={
                    isFetching ? (
                        <RepoRowSkeleton />
                    ) : (
                        <View style={styles.empty}>
                            <Avatar.Icon size={64} icon="database-search" style={{ backgroundColor: 'transparent' }} color={theme.colors.outline} />
                            <Text variant="bodyLarge" style={{ color: theme.colors.outline, marginTop: 16 }}>No repositories found.</Text>
                        </View>
                    )
                }
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    search: { paddingHorizontal: 16, paddingBottom: 12 },
    card: { borderRadius: Shape.large, overflow: 'hidden', marginVertical: 4, marginHorizontal: 16 },
    ripple: { overflow: 'hidden' },
    empty: { padding: 64, alignItems: 'center' },
});
