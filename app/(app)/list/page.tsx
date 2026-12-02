import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ListScreen } from "@/components/ListScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata: Metadata = { title: "Shopping list" };

const one = (v: string | string[] | undefined): string | undefined => (typeof v === "string" ? v : undefined);

export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const [household, params] = await Promise.all([getMyHouseholdOnce(), searchParams]);
  if (!household) redirect("/onboarding");
  return <ListScreen household={household} initialStore={one(params.store)} ic={one(params.ic)} />;
}
