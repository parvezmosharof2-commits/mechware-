import * as React from 'react';

/** The "your role may not do this" note. Kept in its own file so a screen can show it without loading another whole screen. */
export function NoAccess({ permission }: { permission: string }) {
  return (
    <p role="alert" className="rounded-md border border-surface-border bg-surface p-4 text-sm text-text-muted">
      Your role does not allow this action ({permission}).
    </p>
  );
}
