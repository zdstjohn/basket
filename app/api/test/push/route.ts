import { NextResponse } from "next/server";
import { fakeOn } from "@/lib/fake";
import { sentByFake } from "@/lib/push/send";

// Test-only: what the fake push sender was asked to send, for e2e runs. It does not exist unless E2E=1, never on
// Vercel, only against a local database, and only while PUSH_FAKE is on. Anything else answers 404.
const localDatabase = (): boolean => {
  try {
    const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
};

const enabled = () => process.env.E2E === "1" && process.env.VERCEL !== "1" && localDatabase() && fakeOn("PUSH_FAKE");

const notFound = () => new NextResponse(null, { status: 404 });

export async function GET(request: Request) {
  if (!enabled()) return notFound();
  const endpoint = new URL(request.url).searchParams.get("endpoint");
  const sent = sentByFake().filter((s) => endpoint === null || s.endpoint === endpoint);
  return NextResponse.json({ sent });
}

export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
