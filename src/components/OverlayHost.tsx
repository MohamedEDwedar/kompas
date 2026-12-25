import type { ReactNode } from 'react';
import { useOverlay, type DialogId } from '@/state/overlay';
import { Sheet } from './Sheet';
import { Dialog } from './Dialog';
import { Toast } from './Toast';
import { NavDrawer } from './NavDrawer';
import { SHEETS } from './sheets';

type DialogProps = { title: string; body: string; actions: { label: string; variant: 'secondary' | 'primary' | 'danger' | 'text'; onPress: () => void; autofocus?: boolean }[]; children?: ReactNode };

export function OverlayHost() {
  const sheet = useOverlay((s) => s.sheet);
  const dialog = useOverlay((s) => s.dialog);
  const toast = useOverlay((s) => s.toast);
  const closeSheet = useOverlay((s) => s.closeSheet);

  const SheetContent = sheet ? SHEETS[sheet.id]?.() ?? null : null;

  return (
    <>
      {/* A sheet opened from another sheet (Check's category picker) can pass `onDismiss` to go back there
          instead of closing everything when its scrim is tapped. */}
      {/* The side navigation (sh-menu) is a sheet in the store, but its frame is the start-edge panel. */}
      {sheet?.id === 'menu' && <NavDrawer onClose={closeSheet} instant={sheet.instant} returnFocus={sheet.props?.returnFocus} />}
      {sheet && sheet.id !== 'menu' && SheetContent && (
        <Sheet onClose={(sheet.props?.onDismiss as (() => void) | undefined) ?? closeSheet} instant={sheet.instant}>
          <SheetContent {...sheet.props} />
        </Sheet>
      )}
      {dialog && <DialogFromState id={dialog.id} props={dialog.props} />}
      {toast && <Toast text={toast.text} action={toast.action} />}
    </>
  );
}

// A dialog's copy and actions are supplied by the caller of openSheet/openDialog via `props`
// (there is no per-id content registry like sheets/index.ts — nothing in D1 opens a dialog yet).
function DialogFromState({ props }: { id: DialogId; props?: Record<string, unknown> }) {
  const p = (props ?? {}) as Partial<DialogProps>;
  if (!p.title || typeof p.body !== 'string' || !p.actions) return null;
  return <Dialog title={p.title} body={p.body} actions={p.actions} children={p.children} />;
}
