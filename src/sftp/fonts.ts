import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular';
import { JetBrainsMono_700Bold } from '@expo-google-fonts/jetbrains-mono/700Bold';
import type { TextStyle } from 'react-native';

/**
 * Exact monospace font setup from Joon (github.com/scientiac/joon):
 * JetBrains Mono provides uniform glyph advances plus full box-drawing and
 * block-element coverage so ASCII/ANSI art lines up identically across Android.
 */
export const MONO = 'JetBrainsMono';
export const MONO_BOLD = 'JetBrainsMono-Bold'; // custom fonts don't synthesise bold on Android

export const fontAssets = {
  [MONO]: JetBrainsMono_400Regular,
  [MONO_BOLD]: JetBrainsMono_700Bold,
};

export const MONO_FONT_SIZE = 14;

/** Exact Joon metric: floor(fontSize * 1.31) so box-drawing glyphs touch with zero vertical gap. */
export function monoMetrics(fontSize = MONO_FONT_SIZE) {
  return {
    fontSize,
    lineHeight: Math.floor(fontSize * 1.31),
  };
}

export const MONO_LINE_HEIGHT = monoMetrics(MONO_FONT_SIZE).lineHeight; // 18

/**
 * Shared text style applied identically to BOTH the monospace editor TextInput
 * and live preview Text blocks for 1:1 character alignment and visual parity.
 */
export const MONO_TEXT_STYLE: TextStyle = {
  fontFamily: MONO,
  fontSize: MONO_FONT_SIZE,
  lineHeight: MONO_LINE_HEIGHT,
  letterSpacing: 0,
  includeFontPadding: false,
};
