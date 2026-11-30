"use client";

import * as React from "react";
import { Printer } from "lucide-react";
import { printedAction } from "@/actions/service";

/** Opens the browser print dialog once (58/80 mm thermal or A4) and counts the print for bills. */
export function AutoPrint({ billId }: { billId?: string }) {
  const done = React.useRef(false);
  React.useEffect(() => {
    if (done.current) return;
    done.current = true;
    (billId ? printedAction({ billId }).catch(() => null) : Promise.resolve()).finally(() => setTimeout(() => window.print(), 300));
  }, [billId]);
  return (
    <button onClick={() => window.print()} className="no-print fixed top-3 right-3 flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-2 text-sm text-white">
      <Printer className="size-4" /> Print again
    </button>
  );
}
