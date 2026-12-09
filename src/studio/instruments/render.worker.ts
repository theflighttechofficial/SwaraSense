// Web Worker entry: renders instrument samples off the UI thread.
import { renderSpec, type RenderSpec } from './render';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = (e: MessageEvent) => {
  const { id, spec } = e.data as { id: number; spec: RenderSpec };
  try {
    const data = renderSpec(spec);
    scope.postMessage({ id, data }, [data.buffer]);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
