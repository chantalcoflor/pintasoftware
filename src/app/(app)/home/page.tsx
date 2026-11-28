import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth/permissions";

export default async function HomeRedirect() {
  const { user } = await requireUser();
  redirect(user.homePath);
}
