import { notFound } from "next/navigation";
import OutpostApp from "../components/OutpostApp";
import OutpostAppCanyon from "../components/OutpostAppCanyon";
import { isAuthed } from "../lib/auth";
import { readDashboard } from "../lib/store";
import { canyonHubEnabled, canyonLookEnabled } from "../lib/canyonHub/hubToggle";
import ViewShell from "../components/ViewShell";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Page() {
  if (!(await isAuthed())) notFound();
  // Look toggle: classic live-board look by default; CANYON=1 (or NEXT_PUBLIC_CANYON=1) shows the canyon redesign.
  const canyon = canyonLookEnabled();
  const initial = await readDashboard();
  // Canyon hub (walkable starter) only inside canyon mode, and only when CANYON_HUB=1 too.
  return <ViewShell initial={initial} canyon={canyon} hub={canyonHubEnabled()} />;
}
