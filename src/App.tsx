import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useUpdates } from "./platform";
import { initialView, watchRuntime } from "./runtime/client";
import { watchWindowClose } from "./runtime/window";
import { OperationDialog } from "./features/tasks/OperationDialog";
import { CancelReadButton } from "./features/workspace/CancelReadButton";
import { WorkspaceEditor } from "./features/workspace/WorkspaceEditor";
import { WorkspaceSheet } from "./features/workspace/WorkspaceSheet";
import { WorkspaceToolbar } from "./features/workspace/WorkspaceToolbar";
import { useNavigation } from "./features/workspace/useNavigation";
import { useWorkspace } from "./features/workspace/useWorkspace";
import "./App.css";
import "./features/workspace/Workspace.css";

export default function App() {
  const updates = useUpdates();
  const [runtime, setRuntime] = useState(initialView);
  const [error, setError] = useState<string | null>(null);
  const [focusedOperation, setFocusedOperation] = useState<string | null>(null);
  useEffect(() => watchRuntime(setRuntime), []);
  useEffect(watchWindowClose, []);
  const controller = useWorkspace(runtime);
  const navigation = useNavigation(runtime, setError);
  const {
    selection: { online },
    openSheet,
  } = navigation;
  const cancelButton = <CancelReadButton onError={setError} />;
  return (
    <div className="studio-shell">
      <div className="studio-titlebar" data-tauri-drag-region>
        {!isTauri() && (
          <span aria-hidden="true" className="window-controls">
            <i />
            <i />
            <i />
          </span>
        )}
        <span data-tauri-drag-region>AhaKey Studio</span>
      </div>
      <WorkspaceToolbar
        runtime={runtime}
        navigation={navigation}
        updateAvailable={!!updates.latest}
        onError={setError}
      />
      {error || controller.storageError ? (
        <div className="global-notice inline-error" role="alert">
          {error ?? controller.storageError}
        </div>
      ) : null}
      {!online && runtime.inspection ? (
        <p className="global-notice freshness">
          以下为上次连接的记录；设备恢复连接后自动更新。
        </p>
      ) : null}
      {online &&
        runtime.inspection?.snapshot.hooks?.approvals.some(
          (a) => a.decision === "pending",
        ) && (
          <button
            className="approval-notice"
            onClick={() => openSheet("hooks")}
          >
            AI 工具正在等待确认 · 查看审批请求
          </button>
        )}
      <WorkspaceEditor
        runtime={runtime}
        navigation={navigation}
        controller={controller}
        onSubmitted={setFocusedOperation}
        cancelButton={cancelButton}
      />
      <WorkspaceSheet
        runtime={runtime}
        navigation={navigation}
        controller={controller}
        about={updates.panel}
        cancelButton={cancelButton}
      />
      {focusedOperation ? (
        <OperationDialog
          id={focusedOperation}
          runtime={runtime}
          controller={controller}
          onClose={() => setFocusedOperation(null)}
        />
      ) : null}
    </div>
  );
}
