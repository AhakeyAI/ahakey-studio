import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import {
  controlOperation,
  describeError,
  normalizeError,
  readOperation,
} from "../../runtime/client";
import type { ClientView, RuntimeError } from "../../runtime/types";
import {
  markSubmission,
  markUncertain,
  pendingTask,
  reconcileOperation,
  recoveryIds,
} from "./operations";
import type { Workspace } from "./state";

export function useTaskRecovery(
  runtime: ClientView,
  latest: RefObject<Workspace>,
  commit: (update: (state: Workspace) => Workspace) => void,
) {
  const { status, generation } = runtime;
  const attempts = useRef(new Map<string, symbol>());
  useLayoutEffect(() => {
    const active = attempts.current;
    return () => active.clear();
  }, [status, generation]);

  // A newer lookup, a subscription update or a disconnect supersedes a late reply.
  const start = useCallback(
    (id: string) => {
      const task = pendingTask(latest.current, id);
      const token = Symbol(id);
      attempts.current.set(id, token);
      return () =>
        attempts.current.get(id) === token &&
        pendingTask(latest.current, id) === task;
    },
    [latest],
  );

  const queryTask = useCallback(
    async (id: string) => {
      if (status !== "connected") return;
      // A manual lookup during admission could return NOT_FOUND before the
      // Runtime has received the queued write. Its owner will look it up.
      if (
        attempts.current.has(id) &&
        pendingTask(latest.current, id)?.status === "pending"
      )
        return;
      const current = start(id);
      let operation;
      try {
        operation = await readOperation(generation, id);
      } catch (error) {
        if (current())
          commit((state) => markUncertain(state, id, describeError(error)));
        return;
      }
      if (current() && operation.operationId === id)
        commit((state) => reconcileOperation(state, operation));
    },
    [status, generation, start, commit, latest],
  );

  // Editors persist their draft and task first. An acknowledgement alone cannot
  // clear the draft. A lost acknowledgement only permits a read of the same ID.
  async function submitTask<
    Request extends { operationId: string; deviceId: string },
  >(
    request: Request,
    send: (
      generation: number,
      request: Request,
    ) => Promise<{ operationId: string }>,
  ) {
    const id = request.operationId;
    const task = pendingTask(latest.current, id);
    if (
      task?.status !== "pending" ||
      task.request.deviceId !== request.deviceId ||
      attempts.current.has(id)
    )
      return;
    const current = start(id);
    let failure: RuntimeError | undefined;
    try {
      await send(generation, request);
    } catch (error) {
      failure = normalizeError(error);
    }
    if (!current()) return;
    if (failure && !failure.outcomeUnknown) {
      commit((state) => markSubmission(state, id, "rejected", failure.message));
      throw failure;
    }
    commit((state) =>
      failure
        ? markUncertain(state, id, failure.message)
        : markSubmission(state, id, "accepted"),
    );
    await queryTask(id);
  }

  const operations = runtime.inspection?.snapshot.operations;

  async function controlTask(id: string, resume: boolean) {
    const operation = operations?.find((op) => op.operationId === id);
    const task = pendingTask(latest.current, id);
    if (
      status !== "connected" ||
      !operation ||
      (task && task.request.deviceId !== operation.deviceId)
    )
      return;
    const current = start(id);
    let receipt;
    try {
      receipt = await controlOperation(generation, id, resume);
    } catch (cause) {
      if (!current()) return;
      const problem = normalizeError(cause);
      if (!problem.outcomeUnknown) throw cause;
      commit((state) => markUncertain(state, id, problem.message));
      await queryTask(id);
      return;
    }
    if (!current()) return;
    if (receipt.operationId === id && receipt.deviceId === operation.deviceId)
      commit((state) => reconcileOperation(state, receipt));
    await queryTask(id);
  }

  useEffect(() => {
    if (status !== "connected") return;
    const snapshot = operations ?? [];
    try {
      commit((state) => snapshot.reduce(reconcileOperation, state));
    } catch {
      // Storage failures are visible and prevent further writes.
      return;
    }
    for (const id of recoveryIds(latest.current, snapshot)) {
      if (!attempts.current.has(id)) void queryTask(id).catch(() => {});
    }
  }, [status, generation, operations, latest, commit, queryTask]);

  return { queryTask, submitTask, controlTask };
}
