import { markUncertain, reconcileOperation } from "../workspace/operations";
import { useRef, useState } from "react";
import {
  controlOperation,
  describeError,
  normalizeError,
} from "../../runtime/client";
import type { ClientView } from "../../runtime/types";
import type { WorkspaceController } from "../workspace/useWorkspace";

export function useOperationControl(
  id: string,
  runtime: ClientView,
  controller: WorkspaceController,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(runtime);
  live.current = runtime;
  async function query() {
    setError(null);
    try {
      await controller.queryTask(id);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  async function control(resume: boolean) {
    setBusy(true);
    setError(null);
    const generation = runtime.generation;
    try {
      const result = await controlOperation(generation, id, resume);
      if (live.current.generation !== generation) return;
      if (result.operationId === id)
        controller.commit((current) => reconcileOperation(current, result));
      await controller.queryTask(id);
    } catch (cause) {
      if (live.current.generation !== generation) return;
      const problem = normalizeError(cause);
      setError(describeError(cause));
      if (problem.outcomeUnknown) {
        try {
          controller.commit((current) =>
            markUncertain(current, id, problem.message),
          );
        } catch (error) {
          setError(describeError(error));
        }
      }
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, query, control };
}
