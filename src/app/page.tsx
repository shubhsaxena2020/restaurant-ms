import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { homeFor } from "@/lib/permissions";

export default async function Home() {
  const u = await getUser();
  redirect(u ? homeFor(u.role) : "/login");
}
