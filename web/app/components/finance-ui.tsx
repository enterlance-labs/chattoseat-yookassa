import { Dialog } from "@base-ui/react/dialog";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  IconCircleXFilled as X,
  IconCircleArrowUpRightFilled as ArrowUpRight,
  IconCircleCheckFilled as CircleCheck,
  IconClockFilled as CircleDashed,
  IconCircleXFilled as CircleX,
} from "@tabler/icons-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "./ui/button";
import type { FinanceOrder } from "~/lib/finance.types";
import { signalLabels, statusLabels } from "~/lib/finance";
export function Status({ order }: { order: FinanceOrder }) {
  const Icon =
    order.status === "succeeded"
      ? CircleCheck
      : order.status === "canceled"
        ? CircleX
        : CircleDashed;
  return (
    <span
      className={`status-pill ${order.status === "succeeded" ? "status-success" : order.status === "canceled" ? "status-muted" : "status-warning"}`}
    >
      <Icon className="size-3.5" />
      {statusLabels[order.status]}
    </span>
  );
}
export function Signal({ order }: { order: FinanceOrder }) {
  if (order.signal === "none")
    return <span className="text-muted-foreground">—</span>;
  return (
    <span
      className={`text-xs ${order.signal === "lost" || order.signal === "duplicate" ? "text-warning" : "text-success"}`}
    >
      {signalLabels[order.signal]}
    </span>
  );
}
export function PageTitle({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 max-w-full">
        <h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
        <p className="mt-2 text-sm break-words text-muted-foreground">
          {description}
        </p>
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </div>
  );
}
export function SectionTitle({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {description && (
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </div>
  );
}
export function Empty({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-muted/40 px-6 py-16 text-center">
      <CircleCheck className="mb-2 size-7 text-muted-foreground" />
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
export function SmallLink({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      onClick={onClick}
    >
      {children}
      <ArrowUpRight className="size-3.5" />
    </button>
  );
}
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [present, setPresent] = useState(open);
  useEffect(() => {
    if (open) setPresent(true);
  }, [open]);
  return (
    <Dialog.Root
      open={open || present}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <AnimatePresence onExitComplete={() => setPresent(false)}>
        {open && (
          <Dialog.Portal keepMounted>
            <Dialog.Backdrop
              render={
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                />
              }
              className="fixed inset-0 z-50 bg-overlay"
            />
            <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
              <Dialog.Popup
                render={
                  <motion.div
                    initial={
                      reduced
                        ? { opacity: 0 }
                        : { opacity: 0, y: 8, scale: 0.98 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      reduced
                        ? { opacity: 0 }
                        : { opacity: 0, y: 4, scale: 0.99 }
                    }
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  />
                }
                className="pointer-events-auto max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-popover p-6 text-popover-foreground shadow-xl outline-none"
              >
                <div className="mb-5 flex items-start justify-between gap-4">
                  <div>
                    <Dialog.Title className="text-lg font-semibold">
                      {title}
                    </Dialog.Title>
                    <Dialog.Description className="mt-2 text-sm text-muted-foreground">
                      {description || "Данные демонстрационного магазина"}
                    </Dialog.Description>
                  </div>
                  <Dialog.Close
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Закрыть окно"
                      />
                    }
                  >
                    <X />
                  </Dialog.Close>
                </div>
                {children}
              </Dialog.Popup>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
