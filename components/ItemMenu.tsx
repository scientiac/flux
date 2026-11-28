import React, { forwardRef, memo, useImperativeHandle, useState } from 'react';
import { Divider, Menu, useTheme } from 'react-native-paper';

export type MenuEntry = { key: string; title: string; icon: string; destructive?: boolean };
export type ItemMenuHandle<C> = { open: (anchor: { x: number; y: number }, context: C) => void };

/**
 * Context menu that owns its own open/anchor state. Opening it re-renders only
 * the menu, not the (heavy) screen behind it, so it appears immediately.
 */
function ItemMenuInner<C>(
    { entriesFor, onSelect }: { entriesFor: (context: C) => MenuEntry[]; onSelect: (key: string, context: C) => void },
    ref: React.Ref<ItemMenuHandle<C>>,
) {
    const theme = useTheme();
    const [state, setState] = useState<{ visible: boolean; anchor: { x: number; y: number }; context: C | null }>({ visible: false, anchor: { x: 0, y: 0 }, context: null });
    useImperativeHandle(ref, () => ({ open: (anchor, context) => setState({ visible: true, anchor, context }) }), []);
    const close = () => setState(s => ({ ...s, visible: false }));
    const entries = state.context ? entriesFor(state.context) : [];

    return (
        <Menu visible={state.visible} onDismiss={close} anchor={state.anchor}>
            {entries.map((e, i) => (
                <React.Fragment key={e.key}>
                    {e.destructive && i > 0 ? <Divider /> : null}
                    <Menu.Item
                        title={e.title}
                        leadingIcon={e.icon}
                        titleStyle={e.destructive ? { color: theme.colors.error } : undefined}
                        onPress={() => {
                            const ctx = state.context;
                            close();
                            if (ctx) onSelect(e.key, ctx);
                        }}
                    />
                </React.Fragment>
            ))}
        </Menu>
    );
}

const ItemMenu = memo(forwardRef(ItemMenuInner)) as <C>(props: { entriesFor: (context: C) => MenuEntry[]; onSelect: (key: string, context: C) => void; ref?: React.Ref<ItemMenuHandle<C>> }) => React.ReactElement;
export default ItemMenu;
