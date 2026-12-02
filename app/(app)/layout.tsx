import { redirect } from "next/navigation";
import { StoreSetupProvider } from "@/components/StoreSetup";
import { cartChains } from "@/lib/kroger/cart-chains";
import { isInstacartConfigured } from "@/lib/instacart/config";
import { BottomNav } from "@/components/BottomNav";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";
import { createServerClient } from "@/lib/db/server";
import { countPeople } from "@/lib/db/queries/household";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = await createServerClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const household = await getMyHouseholdOnce();
  // A household with nobody in it is unfinished: send them back to finish setup.
  if (!household || (await countPeople(sb, household.id)) === 0) {
    redirect("/onboarding");
  }

  return (
    <StoreSetupProvider cartChains={cartChains()} safeway={isInstacartConfigured()}>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
        <main className="flex flex-1 flex-col">{children}</main>
        <BottomNav />
        <RegisterServiceWorker />
      </div>
    </StoreSetupProvider>
  );
}
