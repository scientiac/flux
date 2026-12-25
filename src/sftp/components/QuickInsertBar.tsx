import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { Shape } from '../../../constants/theme';
import { MONO } from '../fonts';

export interface SyntaxInsertion {
  /** Updated document content after injecting the snippet without breaking line alignment. */
  nextContent: string;
  /** Desired caret selection after injection. */
  nextSelection: { start: number; end: number };
}

type SnippetKind = 'h1' | 'h2' | 'h3' | 'link' | 'quote' | 'list' | 'code' | 'rule';

interface SnippetButton {
  kind: SnippetKind;
  label: string;
  icon?: string;
  accessibilityLabel: string;
}

const SNIPPETS: SnippetButton[] = [
  { kind: 'h1', label: 'H1', accessibilityLabel: 'Insert heading level 1' },
  { kind: 'h2', label: 'H2', accessibilityLabel: 'Insert heading level 2' },
  { kind: 'h3', label: 'H3', accessibilityLabel: 'Insert heading level 3' },
  { kind: 'link', label: '=>', icon: 'link-variant', accessibilityLabel: 'Insert Gemtext link' },
  { kind: 'code', label: '```', icon: 'code-tags', accessibilityLabel: 'Insert preformatted code block' },
  { kind: 'quote', label: '>', icon: 'format-quote-open', accessibilityLabel: 'Insert quote line' },
  { kind: 'list', label: '*', icon: 'format-list-bulleted', accessibilityLabel: 'Insert list item' },
  { kind: 'rule', label: '───', accessibilityLabel: 'Insert horizontal box-drawing rule' },
];

/**
 * Computes exact text and caret placement when injecting Gemtext/ASCII syntax
 * into a monospace buffer so surrounding ASCII art stays aligned on its own lines.
 */
export function applySyntaxSnippet(
  content: string,
  selection: { start: number; end: number },
  kind: SnippetKind
): SyntaxInsertion {
  const start = Math.max(0, Math.min(selection.start, content.length));
  const end = Math.max(start, Math.min(selection.end, content.length));
  const before = content.slice(0, start);
  const selected = content.slice(start, end);
  const after = content.slice(end);
  const atLineStart = start === 0 || content[start - 1] === '\n';
  const atLineEnd = end === content.length || content[end] === '\n';

  if (kind === 'code') {
    const lead = atLineStart ? '' : '\n';
    const trail = atLineEnd ? '' : '\n';
    if (selected.length > 0) {
      const inner = selected.endsWith('\n') ? selected : `${selected}\n`;
      const block = `${lead}\`\`\`\n${inner}\`\`\`${trail}`;
      const caretPos = start + block.length;
      return {
        nextContent: before + block + after,
        nextSelection: { start: caretPos, end: caretPos },
      };
    }
    const block = `${lead}\`\`\`\n\n\`\`\`${trail}`;
    const caretPos = start + lead.length + 4; // inside the blank line between fences
    return {
      nextContent: before + block + after,
      nextSelection: { start: caretPos, end: caretPos },
    };
  }

  if (kind === 'rule') {
    const lead = atLineStart ? '' : '\n';
    const trail = atLineEnd ? '' : '\n';
    const rule = `${lead}────────────────────────────────${trail}`;
    const caretPos = start + rule.length;
    return {
      nextContent: before + rule + after,
      nextSelection: { start: caretPos, end: caretPos },
    };
  }

  const prefixMap: Record<Exclude<SnippetKind, 'code' | 'rule'>, string> = {
    h1: '# ',
    h2: '## ',
    h3: '### ',
    link: '=> ',
    quote: '> ',
    list: '* ',
  };

  const prefix = prefixMap[kind];
  const lead = atLineStart ? '' : '\n';
  const snippet = kind === 'link' && selected.length > 0
    ? `${lead}=> ${selected} `
    : `${lead}${prefix}${selected}`;
  const caretPos = start + snippet.length;
  return {
    nextContent: before + snippet + after,
    nextSelection: { start: caretPos, end: caretPos },
  };
}

/**
 * Compact Material You quick-insert bar docked above the keyboard in the SFTP/Gemtext
 * editor. Uses keyboardShouldPersistTaps="always" so tapping never drops keyboard focus.
 */
export function QuickInsertBar({
  onInsert,
}: {
  onInsert: (kind: SnippetKind) => void;
}) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: theme.colors.elevation.level2,
          borderTopColor: theme.colors.outlineVariant,
        },
      ]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={styles.row}
      >
        {SNIPPETS.map((item) => (
          <Pressable
            key={item.kind}
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel}
            android_ripple={{ color: theme.colors.primary + '30', borderless: false }}
            onPress={() => {
              Haptics.selectionAsync();
              onInsert(item.kind);
            }}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: pressed ? theme.colors.primaryContainer : theme.colors.secondaryContainer,
                borderColor: theme.colors.outlineVariant,
              },
            ]}
          >
            {item.icon ? (
              <MaterialCommunityIcons
                name={item.icon as any}
                size={15}
                color={theme.colors.onSecondaryContainer}
              />
            ) : null}
            <Text
              style={[
                styles.chipLabel,
                {
                  color: theme.colors.onSecondaryContainer,
                  fontFamily: item.kind.startsWith('h') ? undefined : MONO,
                },
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
  },
  row: {
    paddingHorizontal: 12,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: Shape.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    overflow: 'hidden',
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: '700',
    includeFontPadding: false,
  },
});
