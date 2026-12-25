import React from 'react';
import { Linking, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { Shape } from '../../constants/theme';
import { MONO_TEXT_STYLE } from './fonts';

/**
 * Lightweight Gemtext (.gmi) parser and React Native renderer for Flux's Preview screen.
 * Implements the full Gemini text/gemini line-type specification with zero external deps.
 * Preformatted blocks use Joon's exact JetBrains Mono pipeline for ASCII/box-drawing parity.
 */
export type GemtextBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'link'; url: string; label: string }
  | { type: 'quote'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'pre'; alt: string; lines: string[] }
  | { type: 'paragraph'; text: string }
  | { type: 'blank' };

export function parseGemtext(source: string): GemtextBlock[] {
  const lines = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const blocks: GemtextBlock[] = [];
  let inPre = false;
  let preAlt = '';
  let preLines: string[] = [];
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length) {
      blocks.push({ type: 'list', items: listItems });
      listItems = [];
    }
  };

  for (const line of lines) {
    if (line.startsWith('```')) {
      flushList();
      if (inPre) {
        blocks.push({ type: 'pre', alt: preAlt, lines: preLines });
        inPre = false;
        preAlt = '';
        preLines = [];
      } else {
        inPre = true;
        preAlt = line.slice(3).trim();
      }
      continue;
    }

    if (inPre) {
      preLines.push(line);
      continue;
    }

    if (line.startsWith('###')) {
      flushList();
      blocks.push({ type: 'heading', level: 3, text: line.slice(3).trim() });
    } else if (line.startsWith('##')) {
      flushList();
      blocks.push({ type: 'heading', level: 2, text: line.slice(2).trim() });
    } else if (line.startsWith('#')) {
      flushList();
      blocks.push({ type: 'heading', level: 1, text: line.slice(1).trim() });
    } else if (line.startsWith('=>')) {
      flushList();
      const rest = line.slice(2).trim();
      const match = rest.match(/^(\S+)(?:\s+(.*))?$/);
      if (match) {
        blocks.push({ type: 'link', url: match[1], label: (match[2] || match[1]).trim() });
      }
    } else if (line.startsWith('>')) {
      flushList();
      blocks.push({ type: 'quote', text: line.slice(1).trimStart() });
    } else if (line.startsWith('* ')) {
      listItems.push(line.slice(2).trim());
    } else if (!line.trim()) {
      flushList();
      blocks.push({ type: 'blank' });
    } else {
      flushList();
      blocks.push({ type: 'paragraph', text: line });
    }
  }

  flushList();
  if (inPre && preLines.length) {
    blocks.push({ type: 'pre', alt: preAlt, lines: preLines });
  }
  return blocks;
}

/** Extract a concise card preview (first heading + body snippet, including preformatted blocks) for the file browser. */
export function gemtextSnippet(source: string): { title?: string; text: string; mono?: boolean } {
  const blocks = parseGemtext(source);
  let title: string | undefined;
  let hasPre = false;
  const parts: string[] = [];
  let total = 0;

  for (const b of blocks) {
    if (b.type === 'blank') continue;
    if (!title && b.type === 'heading' && b.text) {
      title = b.text;
      continue;
    }
    let chunk = '';
    if (b.type === 'heading' && b.text) chunk = b.text;
    else if (b.type === 'paragraph') chunk = b.text.trim();
    else if (b.type === 'link') chunk = `→ ${b.label}`;
    else if (b.type === 'quote') chunk = b.text.trim();
    else if (b.type === 'list') chunk = b.items.map((i) => `• ${i}`).join('\n');
    else if (b.type === 'pre') {
      const lines = b.lines.filter((l) => l.trim().length > 0);
      if (lines.length) {
        hasPre = true;
        chunk = lines.slice(0, 6).join('\n');
      } else if (b.alt) {
        chunk = `[${b.alt}]`;
      }
    }
    if (!chunk) continue;
    parts.push(chunk);
    total += chunk.length + 1;
    if (total >= 320) break;
  }

  return { title, text: parts.join('\n').slice(0, 320).trim(), mono: hasPre };
}

function isSafeOpenableUrl(url: string): boolean {
  return /^(https?|gemini|gopher|spartan|finger|mailto):/i.test(url);
}

/**
 * Renders Gemtext blocks using Flux's active Material You theme and Joon's exact
 * JetBrains Mono metrics for preformatted ASCII/box-drawing blocks.
 */
export function GemtextPreview({ content }: { content: string }) {
  const theme = useTheme();
  const blocks = React.useMemo(() => parseGemtext(content), [content]);
  const h = React.createElement;

  const children = blocks.map((block, i) => {
    switch (block.type) {
      case 'blank':
        return h(View, { key: i, style: styles.blank });
      case 'heading': {
        const headingStyle =
          block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3;
        return h(
          RNText,
          { key: i, style: [headingStyle, { color: theme.colors.primary }] },
          block.text
        );
      }
      case 'link': {
        const openable = isSafeOpenableUrl(block.url);
        return h(
          RNText,
          {
            key: i,
            onPress: openable ? () => Linking.openURL(block.url).catch(() => {}) : undefined,
            style: [
              styles.link,
              {
                color: openable ? theme.colors.primary : theme.colors.onSurfaceVariant,
              },
            ],
          },
          `=> ${block.label}`,
          block.label !== block.url
            ? h(
                RNText,
                { style: [styles.linkUrl, { color: theme.colors.onSurfaceVariant }] },
                `  (${block.url})`
              )
            : null
        );
      }
      case 'quote':
        return h(
          View,
          {
            key: i,
            style: [
              styles.quoteBox,
              {
                borderColor: theme.colors.primary,
                backgroundColor: theme.colors.surfaceVariant + '55',
              },
            ],
          },
          h(RNText, { style: [styles.quoteText, { color: theme.colors.onSurfaceVariant }] }, block.text)
        );
      case 'list':
        return h(
          View,
          { key: i, style: styles.list },
          block.items.map((item, j) =>
            h(
              RNText,
              { key: j, style: [styles.listItem, { color: theme.colors.onSurface }] },
              `•  ${item}`
            )
          )
        );
      case 'pre':
        return h(
          View,
          { key: i, style: styles.preWrap },
          block.alt
            ? h(
                RNText,
                { style: [styles.preAlt, { color: theme.colors.onSurfaceVariant }] },
                block.alt
              )
            : null,
          h(
            View,
            {
              style: [
                styles.preBox,
                {
                  backgroundColor: theme.dark ? theme.colors.elevation.level2 : theme.colors.surfaceVariant,
                  borderColor: theme.colors.outlineVariant,
                },
              ],
            },
            h(
              ScrollView,
              {
                horizontal: true,
                showsHorizontalScrollIndicator: false,
                contentContainerStyle: styles.preScrollContent,
              },
              h(
                RNText,
                {
                  selectable: true,
                  style: [MONO_TEXT_STYLE, { color: theme.colors.onSurface }],
                },
                block.lines.join('\n')
              )
            )
          )
        );
      case 'paragraph':
        return h(
          RNText,
          { key: i, style: [styles.paragraph, { color: theme.colors.onSurface }] },
          block.text
        );
    }
  });

  return h(View, { style: styles.root }, ...children);
}

/**
 * Full-document monospace preview for non-Gemtext SFTP files (.plan, gophermap,
 * .project, spartan, ASCII art files) using Joon's exact JetBrains Mono pipeline.
 */
export function MonospacePreview({ content }: { content: string }) {
  const theme = useTheme();
  const normalized = React.useMemo(() => content.replace(/\r\n/g, '\n').replace(/\r/g, '\n'), [content]);
  const h = React.createElement;

  return h(
    View,
    {
      style: [
        styles.preBox,
        styles.fullMonoBox,
        {
          backgroundColor: theme.dark ? theme.colors.elevation.level2 : theme.colors.surfaceVariant,
          borderColor: theme.colors.outlineVariant,
        },
      ],
    },
    h(
      ScrollView,
      {
        horizontal: true,
        showsHorizontalScrollIndicator: true,
        contentContainerStyle: styles.preScrollContent,
      },
      h(
        RNText,
        {
          selectable: true,
          style: [MONO_TEXT_STYLE, { color: theme.colors.onSurface }],
        },
        normalized || ' '
      )
    )
  );
}

const styles = StyleSheet.create({
  root: { gap: 4 },
  blank: { height: 10 },
  h1: { fontSize: 28, fontWeight: '700', lineHeight: 36, marginTop: 18, marginBottom: 6, letterSpacing: -0.3 },
  h2: { fontSize: 22, fontWeight: '700', lineHeight: 28, marginTop: 14, marginBottom: 4, letterSpacing: -0.2 },
  h3: { fontSize: 18, fontWeight: '600', lineHeight: 24, marginTop: 10, marginBottom: 2 },
  paragraph: { fontSize: 16, lineHeight: 24 },
  link: { fontSize: 16, lineHeight: 24, fontWeight: '600', textDecorationLine: 'underline', paddingVertical: 2 },
  linkUrl: { fontSize: 12, textDecorationLine: 'none', fontWeight: '400' },
  quoteBox: { borderLeftWidth: 3, paddingLeft: 14, paddingVertical: 8, marginVertical: 4, borderRadius: Shape.small },
  quoteText: { fontSize: 15, lineHeight: 23, fontStyle: 'italic' },
  list: { gap: 4, marginVertical: 4, paddingLeft: 4 },
  listItem: { fontSize: 16, lineHeight: 24 },
  preWrap: { marginVertical: 8 },
  preAlt: { fontSize: 12, marginBottom: 4, marginLeft: 4 },
  // Exact Joon preformatted container styling: 12dp radius, hairline border, 10dp vertical / 12dp horizontal inset.
  preBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Shape.medium,
    overflow: 'hidden',
    paddingVertical: 10,
  },
  fullMonoBox: { minWidth: '100%' },
  preScrollContent: { minWidth: '100%', paddingHorizontal: 12 },
});
