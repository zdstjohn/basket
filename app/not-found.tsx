import Link from "next/link";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ghostButton } from "@/lib/ui";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <ScreenHeader title="That page isn’t here" />
      <div className="bk-gutter pt-4">
        <Link href="/week" className={ghostButton}>
          Go to this week
        </Link>
      </div>
    </main>
  );
}
