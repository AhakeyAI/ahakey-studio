import { useState } from "react";
import { describeError } from "../../runtime/client";
import type { WorkspaceController } from "../workspace/useWorkspace";

export function useOperationControl(
  id: string,
  controller: WorkspaceController,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    error,
    query: () => run(() => controller.queryTask(id)),
    control: (resume: boolean) => run(() => controller.controlTask(id, resume)),
  };
}
