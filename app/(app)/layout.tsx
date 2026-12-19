import { redirect } from "next/navigation";
import { StoreSetupProvider } from "@/components/StoreSetup";
import { cartChains } from "@/lib/kroger/cart-chains";
import { isInstacartConfigured } from "@/lib/instacart/config";
import { BottomNav } from "@/components/BottomNav";
import { SideNav } from "@/components/SideNav";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";
import { currentUserId } from "@/lib/db/auth";
import { createServerClient } from "@/lib/db/server";
import { countPeople } from "@/lib/db/queries/household";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = await createServerClient();
  const userId = await currentUserId(sb);
  if (!userId) redirect("/login");
  const household = await getMyHouseholdOnce();
  // A household with nobody in it is unfinished: send them back to finish setup.
  if (!household || (await countPeople(sb, household.id)) === 0) {
    redirect("/onboarding");
  }

  return (
    <StoreSetupProvider cartChains={cartChains()} safeway={isInstacartConfigured()}>
      {/* Phones: one column. iPad portrait (md): a wider column. iPad landscape and laptops (wide): side menu + content. */}
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col md:max-w-[720px] wide:max-w-none wide:flex-row">
        <SideNav />
        <div className="flex w-full min-w-0 flex-1 flex-col wide:mx-auto wide:max-w-[1200px] wide:pb-[var(--bk-safe-bottom)]">
          <main className="flex flex-1 flex-col">{children}</main>
          <BottomNav />
        </div>
        <RegisterServiceWorker />
      </div>
    </StoreSetupProvider>
  );
}
