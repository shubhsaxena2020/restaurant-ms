"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/action";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;
type BtnProps = React.ComponentProps<typeof Button>;

export function SubmitButton({ children, pendingText, ...rest }: BtnProps & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || rest.disabled} aria-busy={pending} {...rest}>
      {pending ? (
        <>
          <Loader2 className="animate-spin" aria-hidden />
          {pendingText ?? "Saving…"}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

export function FormMessage({ state }: { state: ActionState | undefined }) {
  if (!state?.error && !(state?.ok && state.message)) return null;
  const err = Boolean(state.error);
  return (
    <div role={err ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", err ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>
      {err ? <AlertCircle className="mt-0.5 size-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0" />}
      <span>{state.error ?? state.message}</span>
    </div>
  );
}

const FieldErrors = React.createContext<Record<string, string> | undefined>(undefined);

/** A form bound to a server action with inline + toast feedback and per-field errors. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
  toastOnSuccess = true,
  onSuccess,
  id,
}: {
  action: Action;
  children: React.ReactNode | ((state: ActionState) => React.ReactNode);
  className?: string;
  resetOnSuccess?: boolean;
  toastOnSuccess?: boolean;
  onSuccess?: (s: ActionState) => void;
  id?: string;
}) {
  // Toasts are raised inside the action wrapper (before React commits), so they still show when
  // the result re-renders the page and unmounts this form (e.g. Freeze → Unfreeze).
  const wrapped = React.useCallback(
    async (prev: ActionState, fd: FormData) => {
      const r = await action(prev, fd);
      if (r.ok && toastOnSuccess && r.message) toast.success(r.message);
      return r;
    },
    [action, toastOnSuccess],
  );
  const [state, formAction] = useActionState(wrapped, {} as ActionState);
  const ref = React.useRef<HTMLFormElement>(null);
  const last = React.useRef<ActionState | null>(null);
  React.useEffect(() => {
    if (state === last.current) return;
    last.current = state;
    if (state.ok) {
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.(state);
    }
  }, [state, resetOnSuccess, onSuccess]);
  return (
    <FieldErrors.Provider value={state.fieldErrors}>
      <form ref={ref} action={formAction} className={className} id={id} noValidate={false}>
        {typeof children === "function" ? children(state) : children}
        {(state.error || (state.ok && state.message && !toastOnSuccess)) && (
          <div className="mt-3">
            <FormMessage state={state} />
          </div>
        )}
      </form>
    </FieldErrors.Provider>
  );
}

type FieldProps = {
  label: string;
  name: string;
  hint?: string;
  className?: string;
  required?: boolean;
} & Omit<React.ComponentProps<"input">, "name">;

export function Field({ label, name, hint, className, required, ...input }: FieldProps) {
  const errors = React.useContext(FieldErrors);
  const err = errors?.[name];
  const uid = React.useId();
  const id = `f-${name}-${uid.replace(/:/g, "")}`;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-red-600" aria-hidden> *</span>}
      </Label>
      <Input id={id} name={name} required={required} aria-invalid={Boolean(err)} aria-describedby={err ? `${id}-err` : hint ? `${id}-hint` : undefined} {...input} />
      {err ? (
        <p id={`${id}-err`} className="text-xs text-red-600">
          {err}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextField({ label, name, hint, className, required, ...rest }: { label: string; name: string; hint?: string; className?: string; required?: boolean } & Omit<React.ComponentProps<"textarea">, "name">) {
  const errors = React.useContext(FieldErrors);
  const err = errors?.[name];
  const uid = React.useId();
  const id = `f-${name}-${uid.replace(/:/g, "")}`;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-red-600" aria-hidden> *</span>}
      </Label>
      <Textarea id={id} name={name} required={required} aria-invalid={Boolean(err)} {...rest} />
      {err ? <p className="text-xs text-red-600">{err}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Native select styled like shadcn inputs (works without JS, fast on low-end phones). */
export function SelectField({
  label,
  name,
  options,
  className,
  hint,
  required,
  ...rest
}: { label: string; name: string; options: { value: string; label: string }[]; className?: string; hint?: string; required?: boolean } & Omit<React.ComponentProps<"select">, "name">) {
  const errors = React.useContext(FieldErrors);
  const err = errors?.[name];
  const uid = React.useId();
  const id = `f-${name}-${uid.replace(/:/g, "")}`;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-red-600" aria-hidden> *</span>}
      </Label>
      <NativeSelect id={id} name={name} required={required} aria-invalid={Boolean(err)} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
      {err ? <p className="text-xs text-red-600">{err}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function NativeSelect({ className, ...rest }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:opacity-50",
        className,
      )}
      {...rest}
    />
  );
}

/** One-click action button that posts hidden fields (optionally with a confirm prompt). */
export function InlineAction({
  action,
  fields,
  label,
  variant = "outline",
  size = "sm",
  confirm,
  className,
  icon,
}: {
  action: Action;
  fields: Record<string, string>;
  label: string;
  variant?: BtnProps["variant"];
  size?: BtnProps["size"];
  confirm?: string;
  className?: string;
  icon?: React.ReactNode;
}) {
  const wrapped = React.useCallback(
    async (prev: ActionState, fd: FormData) => {
      const r = await action(prev, fd);
      if (r.error) toast.error(r.error);
      else if (r.ok && r.message) toast.success(r.message);
      return r;
    },
    [action],
  );
  const [, formAction] = useActionState(wrapped, {} as ActionState);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className={cn("inline", className)}
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton variant={variant} size={size} pendingText="…">
        {icon}
        {label}
      </SubmitButton>
    </form>
  );
}
