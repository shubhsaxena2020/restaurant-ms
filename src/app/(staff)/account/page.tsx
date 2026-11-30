import type { Metadata } from "next";
import { requirePage } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { KV, PageHeader, Section } from "@/components/kit";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { changePasswordAction } from "@/actions/session";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const u = await requirePage();
  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader title="My account" />
      <Section>
        <KV items={[["Name", u.name], ["Role", ROLE_LABEL[u.role]], ["Email", u.email], ["Mobile", u.phone]]} />
      </Section>
      <Section title="Change password" description="Other devices are signed out after a change.">
        <ActionForm action={changePasswordAction} className="grid gap-3" resetOnSuccess>
          <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          <Field label="Repeat new password" name="confirm" type="password" autoComplete="new-password" required />
          <SubmitButton className="justify-self-start">Change password</SubmitButton>
        </ActionForm>
      </Section>
    </div>
  );
}
