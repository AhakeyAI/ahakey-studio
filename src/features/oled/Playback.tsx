import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Dialog } from "../../components/Dialog";
import type { PreparedResource } from "../../runtime/types";

function frames(data: string, count: number) {
  if (
    count < 1 ||
    count > 12 ||
    data.length !== count * 160 * 80 * 4 ||
    !/^[0-9a-f]+$/.test(data)
  )
    throw new Error("无效的屏幕预览");
  let offset = 0;
  return Array.from({ length: count }, () => {
    const image = new ImageData(160, 80);
    for (let i = 0; i < image.data.length; i += 4) {
      const value = parseInt(data.slice(offset, offset + 4), 16);
      offset += 4;
      image.data[i] = ((value >> 11) * 255) / 31;
      image.data[i + 1] = (((value >> 5) & 63) * 255) / 63;
      image.data[i + 2] = ((value & 31) * 255) / 31;
      image.data[i + 3] = 255;
    }
    return image;
  });
}
export function Playback({
  resource,
  generation,
  onClose,
}: {
  resource: PreparedResource;
  generation: number;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [images, set] = useState<ImageData[]>([]);
  const [failed, fail] = useState(false);
  const [position, seek] = useState(0);
  const [play, toggle] = useState(
    () => !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    let live = true;
    const resourceId = resource.resourceId;
    invoke<{ resourceId: string; rgb565: string }>("runtime_preview_resource", {
      generation,
      resourceId,
    })
      .then((result) => {
        if (live) {
          if (result.resourceId !== resourceId) throw new Error();
          set(frames(result.rgb565, resource.frameCount));
        }
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [resource.resourceId, resource.frameCount, generation]);
  useEffect(() => {
    if (!play || images.length < 2) return;
    const timer = setInterval(
      () => seek((pos) => (pos + 1) % images.length),
      Math.max(50, resource.intervalMs),
    );
    return () => clearInterval(timer);
  }, [play, images.length, resource.intervalMs]);
  useEffect(() => {
    if (images[position])
      canvas.current?.getContext("2d")?.putImageData(images[position], 0, 0);
  }, [position, images]);
  return (
    <Dialog
      title="预览屏幕画面"
      onClose={onClose}
      actions={
        <button className="secondary-button" onClick={onClose}>
          完成
        </button>
      }
    >
      {failed ? (
        <p role="alert">本地画面已失效，请重新选择素材。</p>
      ) : !images.length ? (
        <p>正在载入…</p>
      ) : (
        <div className="control-stack">
          <canvas
            aria-label="键盘画面预览"
            width="160"
            height="80"
            ref={canvas}
            style={{
              width: "100%",
              maxWidth: 480,
              margin: "auto",
              imageRendering: "pixelated",
              borderRadius: 9,
            }}
          />
          <div>
            160 × 80 · RGB565 · 第 {position + 1} / {images.length} 帧
          </div>
          {images.length > 1 && (
            <>
              <input
                aria-label="预览帧"
                type="range"
                value={position}
                min={0}
                max={images.length - 1}
                onChange={(e) => {
                  toggle(false);
                  seek(+e.target.value);
                }}
              />
              <button
                className="secondary-button"
                onClick={() => toggle(!play)}
              >
                {play ? "暂停播放" : "播放动图"}
              </button>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
