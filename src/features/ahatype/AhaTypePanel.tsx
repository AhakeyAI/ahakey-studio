import { platform } from "../../platform";
import { useEffect, useRef, useState } from "react";
import { ahaTypeRequest, normalizeError } from "../../runtime/client";
import type { AhaTypeRequest, ClientView } from "../../runtime/types";
import {
  accountNotices,
  ahaTypeError,
  membershipLabel,
  quotaText,
} from "./model";
import { CouponForm, RechargePanel } from "./RechargePanel";

export function AhaTypePanel({ runtime }: { runtime: ClientView }) {
  const view = runtime.inspection?.snapshot.ahatype;
  const [phone, setPhone] = useState(
    view?.profile?.phone ?? view?.loginPhone ?? "",
  );
  const [password, setPassword] = useState("");
  const [register, setRegister] = useState(false);
  const [pending, setPending] = useState(0);
  const inFlight = useRef(0);
  const opened = useRef(false);
  const wasLoggedIn = useRef(view?.loggedIn);
  const phoneInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const ready =
    runtime.status === "connected" &&
    runtime.inspection?.methods.includes("ahatype.control") &&
    !!view;
  const busy = pending > 0 || !!view?.busy;
  useEffect(() => {
    if (!ready || busy || opened.current) return;
    opened.current = true;
    if (view.loggedIn) void request({ action: "refresh" });
  }, [ready, busy, view?.loggedIn]);
  useEffect(() => {
    const previous = wasLoggedIn.current;
    wasLoggedIn.current = view?.loggedIn;
    if (view?.loggedIn !== false) return;
    if (previous) setPassword("");
    const frame = requestAnimationFrame(() => {
      // A user may already be typing before the opening frame runs.
      if (!document.activeElement?.closest(".ahatype-panel"))
        phoneInput.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [view?.loggedIn]);
  async function request(params: AhaTypeRequest) {
    if (
      !ready ||
      ((busy || inFlight.current > 0) && params.action !== "closeOrder")
    )
      return false;
    inFlight.current++;
    setPending((n) => n + 1);
    setError(null);
    try {
      await ahaTypeRequest(runtime.generation, params);
      if (
        alive.current &&
        ["login", "register", "logout", "switchAccount"].includes(params.action)
      )
        setPassword("");
      if (alive.current && params.action === "switchAccount")
        setRegister(false);
      return alive.current;
    } catch (cause) {
      if (alive.current)
        setError(ahaTypeError(normalizeError(cause).code, "account"));
      return false;
    } finally {
      inFlight.current--;
      if (alive.current) setPending((n) => n - 1);
    }
  }
  const problem =
    error ?? (view?.error ? ahaTypeError(view.error, "account") : null);
  return (
    <div className="ahatype-panel">
      {!ready && <p role="status">等待支持 AhaType 的 Runtime 连接。</p>}
      {view?.loggedIn ? (
        <section className="system-card">
          <h3>云端账户</h3>
          <p>{view.profile?.phone ?? "已登录"}</p>
          <p role="status">{membershipLabel[view.membership]}</p>
          {view.profile?.validUntil && (
            <p>有效期至 {view.profile.validUntil}</p>
          )}
          {view.profile && (
            <dl className="ahatype-quota">
              <div>
                <dt>每日额度</dt>
                <dd>
                  {quotaText(view.profile.usedDaily, view.profile.limitDaily)}
                </dd>
              </div>
              <div>
                <dt>每周额度</dt>
                <dd>
                  {quotaText(view.profile.usedWeekly, view.profile.limitWeekly)}
                </dd>
              </div>
              <div>
                <dt>每月额度</dt>
                <dd>
                  {quotaText(
                    view.profile.usedMonthly,
                    view.profile.limitMonthly,
                  )}
                </dd>
              </div>
            </dl>
          )}
          <div className="voice-actions">
            <button
              disabled={!ready || busy}
              onClick={() => void request({ action: "refresh" })}
            >
              刷新账户
            </button>
            {view.features?.includes("switchAccount") && (
              <button
                disabled={!ready || busy}
                onClick={() => void request({ action: "switchAccount" })}
              >
                切换账号
              </button>
            )}
            <button
              disabled={!ready || busy}
              onClick={() => void request({ action: "logout" })}
            >
              退出登录
            </button>
          </div>
          {view.features?.includes("payments") && (
            <RechargePanel
              view={view}
              canClose={!!ready}
              disabled={!ready || busy}
              request={request}
            />
          )}
          {view.features?.includes("coupons") && (
            <CouponForm disabled={!ready || busy} request={request} />
          )}
        </section>
      ) : (
        <form
          className="system-card ahatype-login"
          onSubmit={(e) => {
            e.preventDefault();
            void request({
              action: register ? "register" : "login",
              phone,
              password,
            });
          }}
        >
          <h3>{register ? "注册 AhaType" : "登录 AhaType"}</h3>
          <label className="field-label">
            手机号
            <input
              ref={phoneInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  passwordInput.current?.focus();
                }
              }}
              type="tel"
              autoComplete="username"
              maxLength={128}
              value={phone}
              disabled={!!busy}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </label>
          <label className="field-label">
            密码
            <input
              ref={passwordInput}
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              maxLength={1024}
              value={password}
              disabled={!!busy}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <div className="voice-actions">
            <button
              type="submit"
              disabled={!ready || busy || !phone.trim() || !password}
            >
              {busy ? "处理中…" : register ? "注册并登录" : "登录"}
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                setRegister(!register);
                setError(null);
              }}
            >
              {register ? "已有账户，去登录" : "注册账户"}
            </button>
          </div>
        </form>
      )}
      {view?.notice && accountNotices[view.notice] && (
        <p className="inline-notice" role="status">
          {accountNotices[view.notice]}
        </p>
      )}
      {platform.voice && (
        <>
          <p className="field-hint">
            {platform.localWhisper
              ? "Whisper 在本机转写后，AhaType 仅接收文字进行整理。"
              : "先通过 macOS 语音识别得到文字，再交给 AhaType 整理。AhaType 不接收录音。"}
          </p>
          <label className="ahatype-toggle">
            <input
              type="checkbox"
              checked={view?.enabled ?? false}
              disabled={!ready || busy}
              onChange={(e) =>
                void request({
                  action: "setEnabled",
                  enabled: e.target.checked,
                })
              }
            />
            启用 AhaType 云端整理
          </label>
          <p className="field-hint">
            在 Key 1 中分别设置短按和长按是否整理。每段录音开始时确定处理方式。
          </p>
        </>
      )}
      {problem && (
        <p className="inline-notice" role="alert">
          {problem}
        </p>
      )}
      {platform.voice && (
        <p className="field-hint">
          整理超过 8
          秒或服务不可用时使用本地原文。额度不足、会员到期和网络错误会保留登录状态。
        </p>
      )}
    </div>
  );
}
