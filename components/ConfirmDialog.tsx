import * as Haptics from 'expo-haptics';
import React from 'react';
import { StyleSheet } from 'react-native';
import { Button, Dialog, Text, useTheme } from 'react-native-paper';
import { Shape } from '../constants/theme';

type Props = {
    visible: boolean;
    title: string;
    message: React.ReactNode;
    confirmLabel: string;
    onConfirm: () => void;
    onDismiss: () => void;
    /** Red confirm button (deletes, removals). */
    destructive?: boolean;
    /** Require press-and-hold on the confirm button (e.g. deleting a whole folder). */
    holdToConfirm?: boolean;
    cancelLabel?: string;
    /** Optional middle actions, e.g. "Publish" on the leave-editor dialog. */
    extraActions?: { label: string; onPress: () => void }[];
    /** Several real choices: full-width buttons stacked vertically (replaces confirm/extra buttons). */
    stackedActions?: { label: string; icon?: string; tone?: 'filled' | 'tonal' | 'danger'; onPress: () => void }[];
};

/** Compact Material 3 confirmation dialog: short title, one or two lines, text buttons. */
export default function ConfirmDialog({ visible, title, message, confirmLabel, onConfirm, onDismiss, destructive, holdToConfirm, cancelLabel = 'Cancel', extraActions, stackedActions }: Props) {
    const theme = useTheme();
    const confirm = () => {
        Haptics.impactAsync(destructive ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
        onConfirm();
    };
    return (
        <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
            <Dialog.Title style={styles.title}>{title}</Dialog.Title>
            <Dialog.Content style={styles.content}>
                {typeof message === 'string' ? (
                    <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>{message}</Text>
                ) : message}
            </Dialog.Content>
            {stackedActions ? (
                <Dialog.Actions style={styles.stacked}>
                    {stackedActions.map(a => (
                        <Button
                            key={a.label}
                            icon={a.icon}
                            mode={a.tone === 'filled' ? 'contained' : a.tone === 'tonal' ? 'contained-tonal' : 'text'}
                            textColor={a.tone === 'danger' ? theme.colors.error : undefined}
                            onPress={() => {
                                Haptics.impactAsync(a.tone === 'danger' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
                                a.onPress();
                            }}
                            style={styles.stackedButton}
                            contentStyle={{ height: 44 }}
                        >
                            {a.label}
                        </Button>
                    ))}
                    <Button onPress={onDismiss} style={styles.stackedButton} contentStyle={{ height: 44 }}>{cancelLabel}</Button>
                </Dialog.Actions>
            ) : (
            <Dialog.Actions style={styles.actions}>
                <Button onPress={onDismiss}>{cancelLabel}</Button>
                {extraActions?.map(a => <Button key={a.label} onPress={a.onPress}>{a.label}</Button>)}
                <Button
                    textColor={destructive ? theme.colors.error : undefined}
                    onPress={holdToConfirm ? () => Haptics.selectionAsync() : confirm}
                    onLongPress={holdToConfirm ? confirm : undefined}
                    delayLongPress={450}
                >
                    {holdToConfirm ? `Hold to ${confirmLabel.toLowerCase()}` : confirmLabel}
                </Button>
            </Dialog.Actions>
            )}
        </Dialog>
    );
}

/** Bold inline name inside a confirmation message. */
export function Em({ children }: { children: React.ReactNode }) {
    const theme = useTheme();
    return <Text style={{ fontWeight: '700', color: theme.colors.onSurface }}>{children}</Text>;
}

const styles = StyleSheet.create({
    dialog: { borderRadius: Shape.extraLarge, width: 312, alignSelf: 'center' },
    title: { fontSize: 20, lineHeight: 26, marginTop: 20 },
    content: { paddingBottom: 8 },
    actions: { paddingTop: 0 },
    stacked: { flexDirection: 'column', alignItems: 'stretch', paddingTop: 4, paddingHorizontal: 16, paddingBottom: 16, gap: 6 },
    stackedButton: { borderRadius: Shape.full, marginLeft: 0 },
});
