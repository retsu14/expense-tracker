"use client";

import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { Drawer } from "vaul";

import { useMediaQuery } from "@/lib/use-media-query";

type ResponsiveModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
};

export function ResponsiveModal({
  open,
  onOpenChange,
  title,
  description,
  children,
}: ResponsiveModalProps) {
  const desktop = useMediaQuery("(min-width: 768px)");

  if (desktop) {
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-1/2 overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <Dialog.Title className="text-h2">{title}</Dialog.Title>
                {description && (
                  <Dialog.Description className="mt-1 text-body-sm text-fg-muted">
                    {description}
                  </Dialog.Description>
                )}
              </div>
              <Dialog.Close
                aria-label="Close"
                className="-mt-2 -mr-2 flex size-11 cursor-pointer items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                <X className="size-5" aria-hidden />
              </Dialog.Close>
            </div>
            {children}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  // repositionInputs={false}: vaul's default moves the sheet with inline styles
  // whenever the keyboard opens or changes height, and runs iOS scroll hacks
  // that jump the page. The browser's own keyboard handling is steadier.
  // handleOnly: a tap on a field never turns into a drag of the whole sheet.
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} repositionInputs={false} handleOnly>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-overlay" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-xl border-t border-border bg-surface pb-safe outline-none">
          <Drawer.Handle className="mt-3 h-1.5! w-10! shrink-0 bg-border! opacity-100!" />
          <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-4 pb-6">
            <Drawer.Title className="text-h2">{title}</Drawer.Title>
            {description && (
              <Drawer.Description className="mt-1 text-body-sm text-fg-muted">
                {description}
              </Drawer.Description>
            )}
            <div className="mt-4">{children}</div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
