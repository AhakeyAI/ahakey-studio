import { useCallback, useRef, useState } from "react";
import type { ClientView } from "../../runtime/types";
import { emptyWorkspace, restoreWorkspace, type Workspace } from "./state";
import { useTaskRecovery } from "./useTaskRecovery";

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

  const tasks = useTaskRecovery(runtime, latest, commit);
  return {
    workspace,
    storageError,
    commit,
    ...tasks,
    current: latest,
  };
}
export type WorkspaceController = ReturnType<typeof useWorkspace>;
