import { nanoid } from "nanoid";

export interface StoredImage {
  bitmap: ImageBitmap;
  bytes: ArrayBuffer;
  mime: string;
}

/** Points per CSS pixel: images land at 96 DPI, the way browsers lay them out. */
const PT_PER_PX = 0.75;
/** Big photos are scaled down so they sit next to typical pages instead of dwarfing them. */
const MAX_IMAGE_SIDE_PT = 842;

export const isImageFile = (file: File) => /^image\/(png|jpe?g|webp|gif|bmp|avif)$/.test(file.type);

export class ImageStore {
  private images = new Map<string, StoredImage>();

  async add(file: File) {
    const bytes = await file.arrayBuffer();
    const bitmap = await createImageBitmap(new Blob([bytes], { type: file.type }));
    const id = nanoid();
    this.images.set(id, { bitmap, bytes, mime: file.type });
    const fit = Math.min(1, MAX_IMAGE_SIDE_PT / (Math.max(bitmap.width, bitmap.height) * PT_PER_PX));
    return { id, width: bitmap.width * PT_PER_PX * fit, height: bitmap.height * PT_PER_PX * fit };
  }

  /** Re-adds a saved image under its original id. */
  async restore(id: string, bytes: ArrayBuffer, mime: string) {
    if (this.images.has(id)) return;
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
    this.images.set(id, { bitmap, bytes, mime });
  }

  get(id: string) {
    return this.images.get(id) ?? null;
  }

  dispose() {
    this.images.forEach((image) => image.bitmap.close());
    this.images.clear();
  }
}
