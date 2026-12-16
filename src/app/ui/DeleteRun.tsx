"use client";
import { useRouter } from "next/navigation";
import { HoldButton } from "./motion.tsx";

/** Deleting a run is irreversible, so it is press-and-hold rather than a click. */
export function DeleteRun({ id }: { id: string }) {
  const router = useRouter();
  return (
    <HoldButton
      label="Hold to delete"
      doneLabel="Deleted"
      onConfirm={async () => {
        await fetch(`/api/runs/${id}`, { method: "DELETE" });
        router.refresh();
      }}
    />
  );
}
