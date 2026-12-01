'use client';

import * as React from 'react';
import { Button } from '@mechware/ui';
import { Modal, ModalFooter } from './Modal';

/** A yes/no confirmation. Loaded on demand (React.lazy) by ProductPanels. */
export default function ConfirmDialog(props: { open: boolean; title: string; body: React.ReactNode; confirmLabel: string; busy: boolean; onConfirm: () => void; onCancel: () => void; testId: string }) {
  return (
    <Modal open={props.open} onOpenChange={(next) => { if (!next && !props.busy) props.onCancel(); }} title={<>{props.title}</>} description={<>{props.body}</>} contentTestId={props.testId}>
      <ModalFooter>
        <Button type="button" variant="outline" onClick={props.onCancel} disabled={props.busy}>Cancel</Button>
        <Button type="button" onClick={props.onConfirm} isLoading={props.busy} disabled={props.busy}>{props.confirmLabel}</Button>
      </ModalFooter>
    </Modal>
  );
}
