import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { IconButton, useTheme } from 'react-native-paper';
import { Shape, Space } from '../../../constants/theme';
import { MONO } from '../fonts';
import { displayRelativePath, joinRemotePath } from '../path';

/**
 * Horizontally scrollable breadcrumb path-bar for navigating nested SFTP folders.
 * Auto-scrolls to the deepest active segment whenever currentPath changes.
 */
export function SftpPathBar({
  baseLabel,
  basePath,
  currentPath,
  onNavigate,
  onJumpPrompt,
}: {
  baseLabel: string;
  basePath: string;
  currentPath: string;
  onNavigate: (targetPath: string) => void;
  onJumpPrompt?: () => void;
}) {
  const theme = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const rel = basePath && currentPath ? displayRelativePath(currentPath, basePath) : '';
  const segments = rel ? rel.split('/').filter(Boolean) : [];
  const rootDisplay = baseLabel || '~';

  useEffect(() => {
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 40);
    return () => clearTimeout(timer);
  }, [currentPath]);

  const crumbs: { label: string; path: string; isLast: boolean; isRoot: boolean }[] = [
    {
      label: rootDisplay,
      path: basePath,
      isLast: segments.length === 0,
      isRoot: true,
    },
  ];

  let acc = basePath;
  segments.forEach((seg, i) => {
    acc = joinRemotePath(acc, seg);
    crumbs.push({
      label: seg,
      path: acc,
      isLast: i === segments.length - 1,
      isRoot: false,
    });
  });

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.colors.elevation.level2,
            borderColor: theme.colors.outlineVariant,
          },
        ]}
      >
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {crumbs.map((crumb, idx) => (
            <React.Fragment key={crumb.path || `root-${idx}`}>
              {idx > 0 ? (
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={15}
                  color={theme.colors.onSurfaceVariant}
                  style={styles.sep}
                />
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={crumb.isRoot ? 'Go to base directory' : `Go to ${crumb.label}`}
                disabled={!basePath || crumb.isLast}
                onPress={() => {
                  Haptics.selectionAsync();
                  onNavigate(crumb.path);
                }}
                style={({ pressed }) => [
                  styles.crumb,
                  {
                    backgroundColor: crumb.isLast
                      ? theme.colors.secondaryContainer
                      : pressed
                        ? theme.colors.surfaceVariant
                        : 'transparent',
                  },
                ]}
              >
                {crumb.isRoot ? (
                  <MaterialCommunityIcons
                    name="home-outline"
                    size={14}
                    color={crumb.isLast ? theme.colors.onSecondaryContainer : theme.colors.onSurfaceVariant}
                  />
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[
                    styles.crumbText,
                    {
                      color: crumb.isLast
                        ? theme.colors.onSecondaryContainer
                        : theme.colors.onSurfaceVariant,
                      fontWeight: crumb.isLast ? '700' : '500',
                    },
                  ]}
                >
                  {crumb.label}
                </Text>
              </Pressable>
            </React.Fragment>
          ))}
        </ScrollView>
        {onJumpPrompt ? (
          <IconButton
            icon="folder-search-outline"
            size={18}
            iconColor={theme.colors.onSurfaceVariant}
            accessibilityLabel="Jump to folder path"
            onPress={() => {
              Haptics.selectionAsync();
              onJumpPrompt();
            }}
            style={styles.jumpBtn}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Space.edge,
    paddingBottom: 8,
  },
  bar: {
    minHeight: 40,
    borderRadius: Shape.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 2,
    overflow: 'hidden',
  },
  scrollContent: {
    alignItems: 'center',
    paddingRight: 8,
    gap: 2,
  },
  sep: {
    opacity: 0.65,
  },
  crumb: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Shape.full,
    maxWidth: 180,
  },
  crumbText: {
    fontFamily: MONO,
    fontSize: 12,
    includeFontPadding: false,
  },
  jumpBtn: {
    margin: 0,
    width: 34,
    height: 34,
  },
});
