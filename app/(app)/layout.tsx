import { redirect } from "next/navigation";
import { StoreSetupProvider } from "@/components/StoreSetup";
import { cartChains } from "@/lib/kroger/cart-chains";
import { isInstacartConfigured } from "@/lib/instacart/config";
import { ghostButton } from "@/lib/ui";
import { BottomNav } from "@/components/BottomNav";
import { PageTurn } from "@/components/PageTurn";
import { TabsReady } from "@/components/TabsReady";
import { TopNav } from "@/components/TopNav";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";
import { currentUserId } from "@/lib/db/auth";
import { createServerClient } from "@/lib/db/server";
import { getMyHomeOnce } from "@/lib/db/queries/household-server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = await createServerClient();
  const userId = await currentUserId(sb);
  if (!userId) redirect("/login");
  const home = await getMyHomeOnce();
  // A household with nobody in it is unfinished: send them back to finish setup.
  if (!home || home.people === 0) redirect("/onboarding");

  return (
    <StoreSetupProvider cartChains={cartChains()} safeway={isInstacartConfigured()}>
      {/* Phones: one column. iPad portrait (md): a wider column. iPad landscape and laptops (wide): a menu across the top,
          and on a page with a photo pane (data-split) everything else sits on the right-hand page (.bk-shell in globals.css). */}
      <div className="bk-shell flex w-full flex-1 flex-col">
        <div className="flex w-full min-w-0 flex-1 flex-col wide:mx-auto wide:max-w-[1160px] wide:pb-[var(--bk-safe-bottom)]">
          <a href="#page" className={`${ghostButton} bk-skip bg-ground!`}>
            Skip to the page
          </a>
          <TopNav />
          <PageTurn>{children}</PageTurn>
          <BottomNav />
        </div>
        <TabsReady household={home.household} />
        <RegisterServiceWorker />
      </div>
    </StoreSetupProvider>
  );
}
