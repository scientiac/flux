import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Dialog, IconButton, Text as PaperText, useTheme } from 'react-native-paper';
import Field from '../../../components/Field';
import { Shape, Space } from '../../../constants/theme';
import type { NativeExecResult } from '../../../modules/sftp-client/src';
import { MONO, MONO_TEXT_STYLE } from '../fonts';

const HISTORY_KEY_PREFIX = 'flux_sftp_cmd_history_v1_';
const MAX_HISTORY = 10;

const DEFAULT_PRESETS = [
  'ls -la',
  'pwd',
  'git status',
  'git pull',
  'du -sh .',
  'chmod 644 *',
  'date',
];

async function loadHistory(accountId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(`${HISTORY_KEY_PREFIX}${accountId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

async function saveHistory(accountId: string, cmd: string): Promise<string[]> {
  const existing = await loadHistory(accountId);
  const next = [cmd, ...existing.filter((item) => item !== cmd)].slice(0, MAX_HISTORY);
  await AsyncStorage.setItem(`${HISTORY_KEY_PREFIX}${accountId}`, JSON.stringify(next)).catch(() => {});
  return next;
}

/**
 * Popup dialog for entering, inserting, and executing quick SSH commands
 * bound directly to the active SFTP directory.
 */
export function QuickCommandDialog({
  visible,
  accountId,
  cwdDisplay,
  isRunning,
  onDismiss,
  onRun,
}: {
  visible: boolean;
  accountId: string;
  cwdDisplay: string;
  isRunning: boolean;
  onDismiss: () => void;
  onRun: (command: string) => void;
}) {
  const theme = useTheme();
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    if (!visible) return;
    loadHistory(accountId).then(setHistory);
  }, [visible, accountId]);

  const handleSubmit = async () => {
    const trimmed = command.trim();
    if (!trimmed || isRunning) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const updated = await saveHistory(accountId, trimmed);
    setHistory(updated);
    onRun(trimmed);
  };

  const chips = [...new Set([...history, ...DEFAULT_PRESETS])].slice(0, 12);

  return (
    <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
      <Dialog.Title style={styles.dialogTitle}>Quick command</Dialog.Title>
      <Dialog.Content style={{ gap: 12 }}>
        <View
          style={[
            styles.cwdBadge,
            {
              backgroundColor: theme.colors.surfaceVariant,
              borderColor: theme.colors.outlineVariant,
            },
          ]}
        >
          <MaterialCommunityIcons name="folder-outline" size={14} color={theme.colors.onSurfaceVariant} />
          <Text
            numberOfLines={1}
            style={[styles.cwdText, { color: theme.colors.onSurfaceVariant }]}
          >
            {cwdDisplay || '~'}
          </Text>
        </View>

        <Field
          label="Shell command"
          placeholder="ls -la"
          value={command}
          onChangeText={setCommand}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          disableFullscreenUI
          onSubmitEditing={handleSubmit}
          returnKeyType="send"
          contentStyle={{ fontFamily: MONO, fontSize: 14 }}
          left={<Field.Icon icon="console-line" />}
        />

        <View>
          <PaperText
            variant="labelSmall"
            style={{ color: theme.colors.onSurfaceVariant, marginBottom: 6, fontWeight: '700' }}
          >
            QUICK INSERT
          </PaperText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.chipRow}
          >
            {chips.map((preset) => (
              <Pressable
                key={preset}
                onPress={() => {
                  Haptics.selectionAsync();
                  setCommand(preset);
                }}
                style={({ pressed }) => [
                  styles.presetChip,
                  {
                    backgroundColor: pressed
                      ? theme.colors.primaryContainer
                      : theme.colors.secondaryContainer,
                    borderColor: theme.colors.outlineVariant,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.presetLabel,
                    { color: theme.colors.onSecondaryContainer },
                  ]}
                >
                  {preset}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss} disabled={isRunning}>Cancel</Button>
        <Button
          mode="contained"
          icon="play"
          loading={isRunning}
          disabled={!command.trim() || isRunning}
          onPress={handleSubmit}
          style={{ borderRadius: Shape.full }}
        >
          Run
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

/**
 * Expandable terminal output drawer docked cleanly at the bottom of the browser.
 * Stays COLLAPSED by default and expands only when the user taps it.
 */
export function TerminalOutputDrawer({
  result,
  expanded,
  onToggle,
  onClear,
  bottomInset,
}: {
  result: NativeExecResult | null;
  expanded: boolean;
  onToggle: () => void;
  onClear: () => void;
  bottomInset: number;
}) {
  const theme = useTheme();
  if (!result) return null;

  const ok = !result.timedOut && result.exitCode === 0;
  const statusColor = ok ? theme.colors.primary : theme.colors.error;
  const headerBg = ok ? theme.colors.elevation.level3 : theme.colors.errorContainer;
  const headerFg = ok ? theme.colors.onSurface : theme.colors.onErrorContainer;
  const combinedText = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();

  const handleCopy = async () => {
    const payload = [`$ ${result.command}  (${result.cwd})`, result.stdout, result.stderr]
      .filter(Boolean)
      .join('\n');
    await Clipboard.setStringAsync(payload);
    Haptics.selectionAsync();
  };

  return (
    <View
      style={[
        styles.drawerWrap,
        { bottom: 16 + bottomInset },
        expanded ? styles.drawerExpandedWidth : styles.drawerCollapsedWidth,
      ]}
      pointerEvents="box-none"
    >
      <View
        style={[
          styles.drawerCard,
          {
            backgroundColor: theme.colors.elevation.level2,
            borderColor: ok ? theme.colors.outlineVariant : theme.colors.error,
            shadowColor: theme.colors.shadow,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Collapse terminal output' : 'Expand terminal output'}
          onPress={() => {
            Haptics.selectionAsync();
            onToggle();
          }}
          style={[styles.drawerHeader, { backgroundColor: headerBg }]}
        >
          <MaterialCommunityIcons
            name={ok ? 'check-circle-outline' : 'alert-circle-outline'}
            size={18}
            color={statusColor}
          />
          <View style={styles.headerMeta}>
            <Text
              numberOfLines={1}
              style={[styles.headerCmd, { color: headerFg }]}
            >
              $ {result.command}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.headerStatus, { color: headerFg, opacity: 0.78 }]}
            >
              {result.timedOut ? 'Timed out' : `exit ${result.exitCode}`} · {result.durationMs}ms
            </Text>
          </View>
          <MaterialCommunityIcons
            name={expanded ? 'chevron-down' : 'chevron-up'}
            size={20}
            color={headerFg}
          />
        </Pressable>

        {expanded ? (
          <View style={styles.drawerBody}>
            <View style={[styles.cwdStrip, { borderBottomColor: theme.colors.outlineVariant }]}>
              <Text numberOfLines={1} style={[styles.cwdStripText, { color: theme.colors.onSurfaceVariant }]}>
                cwd: {result.cwd}
              </Text>
              <View style={styles.bodyActions}>
                <IconButton
                  icon="content-copy"
                  size={16}
                  onPress={handleCopy}
                  accessibilityLabel="Copy output"
                  style={styles.miniIcon}
                />
                <IconButton
                  icon="close"
                  size={16}
                  onPress={onClear}
                  accessibilityLabel="Dismiss terminal output"
                  style={styles.miniIcon}
                />
              </View>
            </View>
            <ScrollView style={styles.outputVertical} nestedScrollEnabled>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator
                contentContainerStyle={styles.outputHorizontal}
              >
                {result.stdout ? (
                  <Text
                    selectable
                    style={[MONO_TEXT_STYLE, { color: theme.colors.onSurface }]}
                  >
                    {result.stdout}
                  </Text>
                ) : null}
                {result.stderr ? (
                  <Text
                    selectable
                    style={[MONO_TEXT_STYLE, { color: theme.colors.error, marginTop: result.stdout ? 6 : 0 }]}
                  >
                    {result.stderr}
                  </Text>
                ) : null}
                {!combinedText ? (
                  <Text
                    style={[MONO_TEXT_STYLE, { color: theme.colors.onSurfaceVariant, fontStyle: 'italic' }]}
                  >
                    (no output)
                  </Text>
                ) : null}
              </ScrollView>
            </ScrollView>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dialog: { borderRadius: Shape.extraLarge },
  dialogTitle: { fontSize: 20, lineHeight: 26 },
  cwdBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Shape.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cwdText: {
    fontFamily: MONO,
    fontSize: 12,
    flex: 1,
    includeFontPadding: false,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  presetChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: Shape.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  presetLabel: {
    fontFamily: MONO,
    fontSize: 12,
    fontWeight: '600',
    includeFontPadding: false,
  },
  drawerWrap: {
    position: 'absolute',
    left: Space.edge,
    zIndex: 50,
  },
  drawerCollapsedWidth: {
    // Leaves generous clearance next to the New File extended FAB on the bottom right.
    right: 212,
  },
  drawerExpandedWidth: {
    right: Space.edge,
  },
  drawerCard: {
    borderRadius: Shape.large,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    elevation: 6,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 52,
  },
  headerMeta: {
    flex: 1,
  },
  headerCmd: {
    fontFamily: MONO,
    fontSize: 12,
    fontWeight: '700',
    includeFontPadding: false,
  },
  headerStatus: {
    fontSize: 11,
    marginTop: 2,
  },
  drawerBody: {
    maxHeight: 260,
  },
  cwdStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cwdStripText: {
    fontFamily: MONO,
    fontSize: 11,
    flex: 1,
    includeFontPadding: false,
  },
  bodyActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  miniIcon: {
    margin: 0,
    width: 32,
    height: 32,
  },
  outputVertical: {
    maxHeight: 210,
  },
  outputHorizontal: {
    padding: 12,
    flexDirection: 'column',
    minWidth: '100%',
  },
});
