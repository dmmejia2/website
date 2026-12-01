/** Anything that can draw a frame at a given time: both wrap-up styles implement this. */
export interface FrameRenderer {
  readonly W: number;
  readonly H: number;
  readonly duration: number;
  render(ctx: CanvasRenderingContext2D, time: number): void;
}

export interface ExportResult {
  blob: Blob;
  ext: "mp4" | "webm";
  note?: string;
}

const FPS = 30;

/**
 * Renders every frame of the wrap-up to an offscreen canvas and encodes it.
 * Prefers H.264 MP4 through WebCodecs (Instagram-friendly, faster than real time);
 * falls back to real-time MediaRecorder capture where WebCodecs isn't available.
 */
export async function exportVideo(
  renderer: FrameRenderer,
  onProgress: (fraction: number) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  const canvas = document.createElement("canvas");
  canvas.width = renderer.W;
  canvas.height = renderer.H;
  const ctx = canvas.getContext("2d", { alpha: false })!;

  if (typeof VideoEncoder !== "undefined") {
    const mb = await import("mediabunny");
    const codec = await mb.getFirstEncodableVideoCodec(["avc", "vp9", "av1"], {
      width: canvas.width,
      height: canvas.height,
    });
    if (codec) {
      const mp4 = codec === "avc";
      const output = new mb.Output({
        format: mp4 ? new mb.Mp4OutputFormat({ fastStart: "in-memory" }) : new mb.WebMOutputFormat(),
        target: new mb.BufferTarget(),
      });
      const source = new mb.CanvasSource(canvas, { codec, bitrate: 8_000_000, keyFrameInterval: 2 });
      output.addVideoTrack(source, { frameRate: FPS });
      await output.start();
      const frames = Math.ceil(renderer.duration * FPS);
      for (let i = 0; i < frames; i++) {
        if (signal.aborted) {
          await output.cancel();
          throw new DOMException("Export cancelled", "AbortError");
        }
        renderer.render(ctx, i / FPS);
        await source.add(i / FPS, 1 / FPS);
        if (i % 5 === 0) {
          onProgress(i / frames);
          // Let the page breathe so the progress bar repaints.
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      await output.finalize();
      onProgress(1);
      const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer!;
      return {
        blob: new Blob([buf], { type: mp4 ? "video/mp4" : "video/webm" }),
        ext: mp4 ? "mp4" : "webm",
        note: mp4 ? undefined : "This browser can't encode H.264, so the video is WebM. Chrome, Edge or Safari will give you an MP4 for Instagram.",
      };
    }
  }
  return recordRealtime(canvas, ctx, renderer, onProgress, signal);
}

async function recordRealtime(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  renderer: FrameRenderer,
  onProgress: (f: number) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  if (typeof MediaRecorder === "undefined") throw new Error("This browser can't record video. Try a recent Chrome, Edge or Safari.");
  const types = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
  const stream = canvas.captureStream(FPS);
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(250);
  const t0 = performance.now();
  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (signal.aborted) {
        rec.stop();
        reject(new DOMException("Export cancelled", "AbortError"));
        return;
      }
      const t = (performance.now() - t0) / 1000;
      renderer.render(ctx, Math.min(t, renderer.duration));
      onProgress(Math.min(1, t / renderer.duration));
      if (t >= renderer.duration + 0.2) resolve();
      else requestAnimationFrame(tick);
    };
    tick();
  });
  rec.stop();
  await done;
  const mp4 = mimeType.includes("mp4");
  return {
    blob: new Blob(chunks, { type: mp4 ? "video/mp4" : "video/webm" }),
    ext: mp4 ? "mp4" : "webm",
    note: "Recorded in real time — keep this tab in front while it records.",
  };
}
