import { notFound } from "next/navigation";
import { isAuthed } from "../../lib/auth";
import SetupForm from "./SetupForm";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Setup() {
  if (!(await isAuthed())) notFound();
  return <SetupForm />;
}
