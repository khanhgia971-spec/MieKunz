import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-ink/70"
        aria-label="Close dialog"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        className={cn("glass relative z-10 w-full rounded-[28px] p-6", wide ? "max-w-2xl" : "max-w-md")}
      >
        <h2 id="dialog-title" className="font-kunz text-xl tracking-tight">
          {title}
        </h2>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  danger,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <p className="text-sm text-muted">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="rounded-xl px-4 py-2 text-sm text-muted hover:text-paper" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={cn(
            "rounded-xl px-4 py-2 text-sm font-medium",
            danger ? "bg-pink text-ink" : "bg-sky text-ink",
          )}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function PromptDialog({
  open,
  title,
  label,
  value,
  onChange,
  onCancel,
  onSubmit,
  submitLabel = "Save",
}: {
  open: boolean;
  title: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  submitLabel?: string;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <label className="block text-sm text-muted">
        {label}
        <input
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSubmit();
          }}
          className="mt-2 w-full rounded-xl border border-line bg-ink/40 px-3 py-2 text-paper"
        />
      </label>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="rounded-xl px-4 py-2 text-sm text-muted" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="rounded-xl bg-sky px-4 py-2 text-sm font-medium text-ink" onClick={onSubmit}>
          {submitLabel}
        </button>
      </div>
    </Modal>
  );
}
