import { ShortcutRecorder as Recorder } from "../lever/ShortcutRecorder";
import type { Action, Modifier } from "../../runtime/types";

const modifiers: Modifier[] = ["control", "shift", "alt", "gui"];
export function ShortcutRecorder({ change }: { change: (a: Action) => void }) {
  return (
    <Recorder
      onRecord={(keys) =>
        change({
          type: "shortcut",
          keyCode: keys.find((k) => k < 224) ?? 0,
          modifiers: keys
            .filter((k) => k >= 224 && k <= 231)
            .map((k) => modifiers[(k - 224) % 4]),
        })
      }
    />
  );
}
