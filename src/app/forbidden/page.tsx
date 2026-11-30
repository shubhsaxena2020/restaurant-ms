import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export default function Forbidden() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <ShieldAlert className="size-10 text-stone-400" />
      <h1 className="text-xl font-semibold" data-testid="forbidden">
        You don&apos;t have access to this page
      </h1>
      <p className="max-w-sm text-sm text-muted-foreground">Your role does not include this section. Ask the owner if you need access.</p>
      <Link href="/" className="text-sm font-medium underline">
        Go to my home page
      </Link>
    </div>
  );
}
