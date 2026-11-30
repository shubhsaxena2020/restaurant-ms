"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Asks for a reason from the configured list (or a short custom one) before a sensitive action. */
type ReasonProps = { open: boolean; title: string; description?: string; reasons: string[]; confirmLabel: string; destructive?: boolean; onClose: () => void; onConfirm: (reason: string) => void };

export function ReasonDialog(props: ReasonProps) {
  // Remounting the body each time it opens resets the chosen reason.
  return props.open ? <ReasonBody {...props} /> : null;
}

function ReasonBody({ open, title, description, reasons, confirmLabel, destructive, onClose, onConfirm }: ReasonProps) {
  const [reason, setReason] = React.useState("");
  const [custom, setCustom] = React.useState("");
  const final = reason === "__other" ? custom.trim() : reason;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-2" role="radiogroup" aria-label="Reason">
          {[...reasons, "__other"].map((r) => (
            <button key={r} type="button" role="radio" aria-checked={reason === r} onClick={() => setReason(r)} className={cn("rounded-lg border px-3 py-2 text-left text-sm", reason === r ? "border-[var(--brand)] bg-orange-50 font-medium" : "bg-white hover:bg-stone-50")}>
              {r === "__other" ? "Other reason…" : r}
            </button>
          ))}
          {reason === "__other" && <input autoFocus value={custom} onChange={(e) => setCustom(e.target.value.slice(0, 80))} placeholder="Type the reason" className="h-10 rounded-lg border px-3 text-sm" aria-label="Other reason" />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Back
          </Button>
          <Button variant={destructive ? "destructive" : "default"} disabled={final.length < 2} onClick={() => onConfirm(final)} data-testid="reason-confirm">
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
