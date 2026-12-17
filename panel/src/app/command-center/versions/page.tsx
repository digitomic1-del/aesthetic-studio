import { redirect } from "next/navigation";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";
export default async function VersionsAlias() {
  const state = await getAccessState();
  const preview = await getPreviewMode();
  const dev = state.profile?.role === "developer" && preview !== "user";
  if (!dev) redirect("/dashboard");
  redirect("/dashboard/versions");
}
