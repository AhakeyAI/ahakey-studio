import { useCallback, useEffect, useRef, useState } from "react";
import { describeError, readOperation } from "../../runtime/client";
import type { ClientView } from "../../runtime/types";
import { emptyWorkspace, restoreWorkspace, type Workspace } from "./state";
import { markUncertain, reconcileOperation, recoveryIds } from "./operations";

const STORAGE_KEY = "ahakey.studio.keymap.v1";
function load(): { workspace: Workspace; error: string | null } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { workspace: emptyWorkspace(), error: null };
    return { workspace: restoreWorkspace(raw), error: null };
  } catch {
    return {
      workspace: emptyWorkspace(),
      error: "本地草稿记录无法读取。请保留原记录，修复前不会发起写入。",
    };
  }
}

export function useWorkspace(runtime: ClientView) {
  const [initial] = useState(load);
  const [workspace, setWorkspace] = useState(initial.workspace);
  const [storageError, setStorageError] = useState<string | null>(
    initial.error,
  );
  const latest = useRef(workspace);
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  const recovery = useRef({
    generation: runtime.generation,
    attempted: new Set<string>(),
  });

  const commit = useCallback(
    (update: (current: Workspace) => Workspace) => {
      if (initial.error) throw new Error(initial.error);
      const next = update(latest.current);
      if (next === latest.current) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        const message = "本地草稿或任务记录无法保存，请释放存储空间后重试。";
        setStorageError(message);
        throw new Error(message);
      }
      latest.current = next;
      setWorkspace(next);
      setStorageError(null);
    },
    [initial.error],
  );

  const queryTask = useCallback(
    async (id: string) => {
      const { status, generation } = runtimeRef.current;
      if (status !== "connected") return;
      let operation;
      try {
        operation = await readOperation(generation, id);
      } catch (error) {
        if (runtimeRef.current.generation !== generation) return;
        const message = describeError(error);
        commit((state) => markUncertain(state, id, message));
        return;
      }
      if (
        runtimeRef.current.generation !== generation ||
        operation.operationId !== id
      )
        return;
      commit((state) => reconcileOperation(state, operation));
    },
    [commit],
  );

  // Query a missing operation once per connection. Explicit user retries always
  // go through queryTask directly. A new Runtime can reuse the same task ids.
  const operations = runtime.inspection?.snapshot.operations;
  useEffect(() => {
    if (runtime.status !== "connected") return;
    if (recovery.current.generation !== runtime.generation) {
      recovery.current.generation = runtime.generation;
      recovery.current.attempted.clear();
    }
    const { attempted } = recovery.current;
    const snapshot = operations ?? [];
    try {
      commit((current) => snapshot.reduce(reconcileOperation, current));
    } catch {
      // The storage error is visible and prevents further writes.
      return;
    }
    for (const id of recoveryIds(latest.current, snapshot)) {
      if (attempted.has(id)) continue;
      attempted.add(id);
      void queryTask(id).catch(() => {});
    }
  }, [runtime.status, runtime.generation, operations, commit, queryTask]);

  return { workspace, storageError, commit, queryTask, current: latest };
}
export type WorkspaceController = ReturnType<typeof useWorkspace>;
