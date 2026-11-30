"use client";

import { ActionForm, Field, SubmitButton } from "@/components/form";
import { loginAction } from "@/actions/session";

export function LoginForm({ next }: { next: string }) {
  return (
    <ActionForm action={loginAction} className="mt-6 grid gap-4" toastOnSuccess={false}>
      <input type="hidden" name="next" value={next} />
      <Field label="Email or mobile number" name="id" autoComplete="username" required autoFocus className="[&_input]:h-10" />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required className="[&_input]:h-10" />
      <SubmitButton className="h-10 w-full" pendingText="Signing in…">
        Sign in
      </SubmitButton>
    </ActionForm>
  );
}
