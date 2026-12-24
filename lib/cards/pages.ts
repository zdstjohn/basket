import { resizeForUpload } from '@/lib/photos/upload';
import { MAX_PAGES } from './card';

// Browser only. The photos of one recipe, small enough to send together: a request over about 4.5 MB is refused by the
// host, and base64 adds a third, so all of them stay under 3 MB and each under the reader's own 1.5 MB.
const EACH = 1_500_000;
const TOGETHER = 3_000_000;
const EDGES = [2000, 1600, 1280, 1024];

export interface ReadyPage {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

/** Shrinks one photo, keeping it as sharp as its share of the request allows. */
export async function readyPage(file: Blob): Promise<ReadyPage> {
  const share = Math.min(EACH, TOGETHER / MAX_PAGES);
  let blob = await resizeForUpload(file, EDGES[0]);
  for (const edge of EDGES.slice(1)) {
    if (blob.size <= share) break;
    blob = await resizeForUpload(file, edge);
  }
  if (blob.size > EACH) throw new Error('photo too large');
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  bitmap.close?.();
  return { blob, url: URL.createObjectURL(blob), width, height };
}
