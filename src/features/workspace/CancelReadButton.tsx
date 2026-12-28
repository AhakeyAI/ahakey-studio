import { useSyncExternalStore } from "react";
import {
  canCancelRead,
  cancelReads,
  subscribeReads,
} from "../../runtime/reads";

export function CancelReadButton({
  onError,
}: {
  onError: (message: string) => void;
}) {
  const reading = useSyncExternalStore(subscribeReads, canCancelRead);
  if (!reading) return null;
  return (
    <button
      className="secondary-button"
      onClick={() =>
        void cancelReads().catch(() =>
          onError("取消读取失败，请检查后台连接。"),
        )
      }
    >
      取消读取
    </button>
  );
}
