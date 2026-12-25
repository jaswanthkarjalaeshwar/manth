import { notFound } from "next/navigation";
import { getDb } from "../../../core/db.ts";
import { ensureWorker, getRunView } from "../../../discovery/runner.ts";
import { publicDemo } from "../../../demo/mode.ts";
import { recordedRun } from "../../../demo/recorded.ts";
import { Workspace } from "../../ui/Workspace.tsx";

export const dynamic = "force-dynamic";

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^run_[a-f0-9]{16}$/.test(id)) notFound();
  if (publicDemo()) {
    const recorded = recordedRun(id);
    if (!recorded) notFound();
    return <Workspace initial={recorded} demo />;
  }
  ensureWorker(getDb);
  const view = await getRunView(await getDb(), id);
  if (!view) notFound();
  return <Workspace initial={JSON.parse(JSON.stringify(view))} />;
}
