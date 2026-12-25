import React from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { Shape } from '../../constants/theme';

/**
 * Lightweight Gemtext (.gmi) parser and React Native renderer for Flux's Preview screen.
 * Implements the full Gemini text/gemini line-type specification with zero external deps.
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
  const lines = source.replace(/\r\n/g, '\n').split('\n');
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

/** Extract a concise card preview (first heading + body snippet) for the file browser. */
export function gemtextSnippet(source: string): { title?: string; text: string } {
  const blocks = parseGemtext(source);
  let title: string | undefined;
  const parts: string[] = [];

  for (const b of blocks) {
    if (!title && b.type === 'heading' && b.text) {
      title = b.text;
      continue;
    }
    if (b.type === 'paragraph') parts.push(b.text);
    else if (b.type === 'link') parts.push(`→ ${b.label}`);
    else if (b.type === 'quote') parts.push(b.text);
    else if (b.type === 'list') parts.push(b.items.map((i) => `• ${i}`).join('\n'));
    if (parts.join('\n').length >= 320) break;
  }

  return { title, text: parts.join('\n').slice(0, 320) };
}

function isSafeOpenableUrl(url: string): boolean {
  return /^(https?|gemini|gopher|spartan|finger|mailto):/i.test(url);
}

/** Renders Gemtext blocks using Flux's active Material You theme (no JSX so this stays .ts). */
export function GemtextPreview({ content }: { content: string }) {
  const theme = useTheme();
  const blocks = React.useMemo(() => parseGemtext(content), [content]);
  const mono = Platform.select({ ios: 'Courier', default: 'monospace' });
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
          {
            key: i,
            style: [
              styles.preBox,
              {
                backgroundColor: theme.dark ? 'rgba(255,255,255,0.08)' : theme.colors.surfaceVariant,
                borderColor: theme.colors.outlineVariant,
              },
            ],
          },
          block.alt
            ? h(
                RNText,
                { style: [styles.preAlt, { color: theme.colors.onSurfaceVariant }] },
                block.alt
              )
            : null,
          h(
            ScrollView,
            { horizontal: true, showsHorizontalScrollIndicator: false },
            h(
              RNText,
              { style: [styles.preText, { fontFamily: mono, color: theme.colors.onSurfaceVariant }] },
              block.lines.join('\n')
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

const styles = StyleSheet.create({
  root: { gap: 4 },
  blank: { height: 10 },
  h1: { fontSize: 30, fontWeight: '900', lineHeight: 38, marginTop: 18, marginBottom: 6, letterSpacing: -0.4 },
  h2: { fontSize: 23, fontWeight: '800', lineHeight: 30, marginTop: 14, marginBottom: 4, letterSpacing: -0.2 },
  h3: { fontSize: 18, fontWeight: '700', lineHeight: 24, marginTop: 10, marginBottom: 2 },
  paragraph: { fontSize: 16, lineHeight: 25 },
  link: { fontSize: 16, lineHeight: 24, fontWeight: '600', textDecorationLine: 'underline', paddingVertical: 2 },
  linkUrl: { fontSize: 12, textDecorationLine: 'none', fontWeight: '400' },
  quoteBox: { borderLeftWidth: 4, paddingLeft: 14, paddingVertical: 8, marginVertical: 4, borderRadius: Shape.small },
  quoteText: { fontSize: 15, lineHeight: 23, fontStyle: 'italic' },
  list: { gap: 4, marginVertical: 4, paddingLeft: 4 },
  listItem: { fontSize: 16, lineHeight: 24 },
  preBox: { borderWidth: 1, borderRadius: Shape.medium, padding: 14, marginVertical: 8 },
  preAlt: { fontSize: 11, fontWeight: '700', marginBottom: 6, opacity: 0.75, textTransform: 'uppercase' },
  preText: { fontSize: 13, lineHeight: 19 },
});
