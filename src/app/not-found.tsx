import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 px-4 text-center">
      <p className="text-5xl font-semibold text-stone-500">404</p>
      <h1 className="text-lg font-semibold">Page not found</h1>
      <Link href="/" className="text-sm underline">
        Go home
      </Link>
    </div>
  );
}
