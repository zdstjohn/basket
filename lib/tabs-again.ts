"use server";

import { revalidatePath } from "next/cache";

/**
 * Has the phone drop the tabs it fetched ahead, and answers with the page in front made again. An action and not
 * router.refresh(): when a refresh loses its request, Next loads the whole page again, and on an iPhone that happens
 * whenever another page starts loading meanwhile. An action that is lost only fails. It reads and changes nothing itself.
 */
export async function tabsAgain(): Promise<void> {
  revalidatePath("/household");
}
