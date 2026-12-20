import { useRef, useState } from "react";
export function hidCode(code: string): number | null {
  if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3) - 65 + 4;
  if (/^Digit[1-9]$/.test(code)) return Number(code[5]) + 29;
  if (/^F\d+$/.test(code)) {
    const n = Number(code.slice(1));
    return n >= 1 && n <= 12 ? n + 57 : n >= 13 && n <= 24 ? n + 91 : null;
  }
  return (
    (
      {
        Digit0: 39,
        Enter: 40,
        Escape: 41,
        Backspace: 42,
        Tab: 43,
        Space: 44,
        Minus: 45,
        Equal: 46,
        BracketLeft: 47,
        BracketRight: 48,
        Backslash: 49,
        Semicolon: 51,
        Quote: 52,
        Backquote: 53,
        Comma: 54,
        Period: 55,
        Slash: 56,
        CapsLock: 57,
        PrintScreen: 70,
        ScrollLock: 71,
        Pause: 72,
        Insert: 73,
        Home: 74,
        PageUp: 75,
        Delete: 76,
        End: 77,
        PageDown: 78,
        ArrowRight: 79,
        ArrowLeft: 80,
        ArrowDown: 81,
        ArrowUp: 82,
        NumLock: 83,
        NumpadDivide: 84,
        NumpadMultiply: 85,
        NumpadSubtract: 86,
        NumpadAdd: 87,
        NumpadEnter: 88,
        Numpad1: 89,
        Numpad2: 90,
        Numpad3: 91,
        Numpad4: 92,
        Numpad5: 93,
        Numpad6: 94,
        Numpad7: 95,
        Numpad8: 96,
        Numpad9: 97,
        Numpad0: 98,
        NumpadDecimal: 99,
        IntlBackslash: 100,
        ContextMenu: 101,
        ControlLeft: 224,
        ShiftLeft: 225,
        AltLeft: 226,
        MetaLeft: 227,
        ControlRight: 228,
        ShiftRight: 229,
        AltRight: 230,
        MetaRight: 231,
      } as Record<string, number>
    )[code] ?? null
  );
}
export function ShortcutRecorder({
  onRecord,
}: {
  onRecord: (keys: number[]) => void;
}) {
  const [recording, setRecording] = useState(false),
    [error, setError] = useState<string | null>(null);
  const held = useRef<number[]>([]);
  const finish = (keys: number[]) => {
    onRecord(keys);
    setRecording(false);
    held.current = [];
  };
  return (
    <>
      <button
        type="button"
        className="secondary-button"
        data-retain-webview={recording}
        onClick={(event) => {
          event.currentTarget.focus();
          held.current = [];
          setError(null);
          setRecording(!recording);
        }}
        onBlur={() => setRecording(false)}
        onKeyDown={(event) => {
          if (!recording) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          if (event.key === "Escape") {
            setRecording(false);
            return;
          }
          const code = hidCode(event.code);
          if (code == null) {
            setError("未识别这个按键，可在下方手动选择。");
            return;
          }
          const mods = [
            ...(event.ctrlKey ? [224] : []),
            ...(event.shiftKey ? [225] : []),
            ...(event.altKey ? [226] : []),
            ...(event.metaKey ? [227] : []),
          ];
          held.current = mods;
          if (code < 224) finish([...mods, code]);
        }}
        onKeyUp={(event) => {
          if (recording) {
            event.preventDefault();
            event.stopPropagation();
            if (held.current.length) finish(held.current);
          }
        }}
      >
        {recording ? "按下快捷键，Esc 取消" : "录入快捷键"}
      </button>
      {error ? <p className="field-hint">{error}</p> : null}
    </>
  );
}
