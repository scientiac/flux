import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { IconButton, useTheme } from 'react-native-paper';
import { Shape, Space } from '../../../constants/theme';
import { MONO } from '../fonts';
import { displayRelativePath, joinRemotePath } from '../path';

/**
 * Horizontally scrollable breadcrumb path-bar that switches inline into an editable
 * URL/path input (like a regular file manager bar) with a cancel cross button.
 */
export function SftpPathBar({
  baseLabel,
  basePath,
  currentPath,
  onNavigate,
  onJumpPath,
}: {
  baseLabel: string;
  basePath: string;
  currentPath: string;
  onNavigate: (targetPath: string) => void;
  onJumpPath: (rawPath: string) => void;
}) {
  const theme = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const rel = basePath && currentPath ? displayRelativePath(currentPath, basePath) : '';
  const segments = rel ? rel.split('/').filter(Boolean) : [];
  const rootDisplay = baseLabel || '~';
  const editableCurrent = rel ? `${rootDisplay}/${rel}` : rootDisplay;

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (isEditing) return;
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 40);
    return () => clearTimeout(timer);
  }, [currentPath, isEditing]);

  useEffect(() => {
    if (!isEditing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setIsEditing(false);
      return true;
    });
    return () => sub.remove();
  }, [isEditing]);

  const startEditing = () => {
    Haptics.selectionAsync();
    setDraft(editableCurrent);
    setIsEditing(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const cancelEditing = () => {
    Haptics.selectionAsync();
    setIsEditing(false);
  };

  const submitEditing = () => {
    const target = draft.trim();
    setIsEditing(false);
    if (target) onJumpPath(target);
  };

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
            borderColor: isEditing ? theme.colors.primary : theme.colors.outlineVariant,
          },
        ]}
      >
        {isEditing ? (
          <View style={styles.editRow}>
            <MaterialCommunityIcons
              name="folder-outline"
              size={15}
              color={theme.colors.primary}
              style={styles.editIcon}
            />
            <TextInput
              ref={inputRef}
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={submitEditing}
              placeholder="~/public_gemini"
              placeholderTextColor={theme.colors.onSurfaceVariant}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              disableFullscreenUI
              returnKeyType="go"
              selectTextOnFocus
              selectionColor={theme.colors.primary}
              cursorColor={theme.colors.primary}
              style={[styles.editInput, { color: theme.colors.onSurface }]}
            />
          </View>
        ) : (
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
        )}

        <IconButton
          icon={isEditing ? 'close' : 'folder-search-outline'}
          size={18}
          iconColor={isEditing ? theme.colors.primary : theme.colors.onSurfaceVariant}
          accessibilityLabel={isEditing ? 'Cancel path edit' : 'Jump to folder path'}
          onPress={isEditing ? cancelEditing : startEditing}
          style={styles.jumpBtn}
        />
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
  editRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 4,
    gap: 6,
  },
  editIcon: {
    opacity: 0.9,
  },
  editInput: {
    flex: 1,
    fontFamily: MONO,
    fontSize: 12,
    paddingVertical: 6,
    paddingHorizontal: 0,
    includeFontPadding: false,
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
