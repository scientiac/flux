import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Button, Dialog, Text, useTheme } from 'react-native-paper';
import { Shape } from '../../../constants/theme';
import type { HostFingerprint } from '../types';

export function HostKeyTrustDialog({
  probe,
  onDismiss,
  onTrust,
}: {
  probe: Omit<HostFingerprint, 'pinnedAt'> | null;
  onDismiss: () => void;
  onTrust: () => void;
}) {
  const theme = useTheme();
  const mono = Platform.select({ ios: 'Courier', default: 'monospace' });

  return (
    <Dialog visible={!!probe} onDismiss={onDismiss} style={styles.dialog}>
      <Dialog.Title style={styles.title}>Verify server host key</Dialog.Title>
      <Dialog.Content style={{ gap: 12 }}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          First time connecting to{' '}
          <Text style={{ fontWeight: '700', color: theme.colors.onSurface }}>
            {probe ? `${probe.host}:${probe.port}` : ''}
          </Text>
          . Flux will pin this SHA-256 fingerprint in secure storage and alert you if it ever changes.
        </Text>
        <View style={[styles.fpBox, { backgroundColor: theme.colors.secondaryContainer }]}>
          <Text variant="labelSmall" style={{ color: theme.colors.onSecondaryContainer, opacity: 0.75 }}>
            {probe?.keyType || 'host key'}
          </Text>
          <Text
            selectable
            style={[styles.fpText, { fontFamily: mono, color: theme.colors.onSecondaryContainer }]}
          >
            {probe?.fingerprint}
          </Text>
        </View>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>Cancel</Button>
        <Button
          mode="contained"
          onPress={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onTrust();
          }}
          style={{ borderRadius: Shape.full }}
        >
          Trust &amp; pin
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

export function HostKeyMismatchDialog({
  host,
  port,
  expectedFingerprint,
  actualFingerprint,
  hostKeyType,
  visible,
  onDismiss,
  onReplace,
}: {
  host: string;
  port: number;
  expectedFingerprint: string;
  actualFingerprint: string;
  hostKeyType: string;
  visible: boolean;
  onDismiss: () => void;
  onReplace: () => void;
}) {
  const theme = useTheme();
  const mono = Platform.select({ ios: 'Courier', default: 'monospace' });

  return (
    <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
      <Dialog.Title style={[styles.title, { color: theme.colors.error }]}>
        <MaterialCommunityIcons name="shield-alert-outline" size={22} color={theme.colors.error} />{' '}
        Host key changed
      </Dialog.Title>
      <Dialog.Content style={{ gap: 12 }}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          Connection to{' '}
          <Text style={{ fontWeight: '700', color: theme.colors.onSurface }}>
            {host}:{port}
          </Text>{' '}
          was blocked. The server key does not match the pinned fingerprint. Only replace it if the server admin rotated keys.
        </Text>
        <View style={[styles.fpBox, { backgroundColor: theme.colors.surfaceVariant }]}>
          <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
            PINNED (EXPECTED)
          </Text>
          <Text selectable style={[styles.fpText, { fontFamily: mono, color: theme.colors.onSurface }]}>
            {expectedFingerprint}
          </Text>
        </View>
        <View style={[styles.fpBox, { backgroundColor: theme.colors.errorContainer }]}>
          <Text variant="labelSmall" style={{ color: theme.colors.onErrorContainer }}>
            RECEIVED ({hostKeyType || 'unknown'})
          </Text>
          <Text selectable style={[styles.fpText, { fontFamily: mono, color: theme.colors.onErrorContainer }]}>
            {actualFingerprint}
          </Text>
        </View>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>Block</Button>
        <Button
          textColor={theme.colors.error}
          onPress={() => Haptics.selectionAsync()}
          onLongPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            onReplace();
          }}
          delayLongPress={600}
        >
          Hold to replace
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  dialog: { borderRadius: Shape.extraLarge, width: 328, alignSelf: 'center' },
  title: { fontSize: 20, lineHeight: 26 },
  fpBox: { borderRadius: Shape.medium, padding: 12, gap: 4 },
  fpText: { fontSize: 12, lineHeight: 17 },
});
