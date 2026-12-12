/**
 * The module image: the picture learners see on a module's card and at the top of its page. Central keeps it as one JPEG per
 * module (`level-<id>.jpg`, at most 5 MB). The admin accepts JPEG, PNG and WebP, makes a JPEG of it in the browser (at most 1600 px
 * on the long side, on a white background) and sends that. The pure rules are here; the browser conversion is `convertToJpeg`.
 */
export const IMAGE_MAX_SIDE = 1600;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',');

export const IMAGE_LABEL = 'Module image';
export const IMAGE_NOTE = 'Learners see a new image straight away, without a publish. If you replace an image, some phones may show the old one for a while.';
export const UPLOAD_LABEL = 'Upload image';
export const REPLACE_IMAGE_LABEL = 'Replace image';
export const REMOVE_IMAGE_LABEL = 'Remove';
export const NO_IMAGE_TEXT = 'No image yet.';
export const NOT_IMAGE_TEXT = 'Choose a JPEG, PNG or WebP picture.';
export const UNREADABLE_TEXT = "That file can't be read as a picture. Choose a JPEG, PNG or WebP picture.";
export const TOO_BIG_TEXT = 'That picture is still larger than 5 MB after it was made smaller. Choose a smaller one.';
export const STATUS_UNKNOWN_TEXT = "Couldn't check whether this module has an image.";

export const imageSavedText = (name: string): string => `The image of ${name} was saved. Learners see it straight away.`;
export const imageRemovedText = (name: string): string => `The image of ${name} was removed.`;
export const removeImageQuestion = (name: string): string => `Remove the image of ${name}? Learners stop seeing it straight away.`;

/** Is this file one of the three types the field takes? The browser's type decides, with the extension as a fallback for a blank type. */
export function isAcceptedImage(file: { type: string; name: string }): boolean {
  const type = file.type.toLowerCase();
  if (type !== '') return (IMAGE_TYPES as readonly string[]).includes(type);
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

/** The size a picture is drawn at: its own size, or smaller so that its long side is at most `max`; never larger. */
export function fittedSize(width: number, height: number, max: number = IMAGE_MAX_SIDE): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const scale = max / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The address of a module's picture on the media address, with a query that changes when the picture does (so a replaced one is fetched again). */
export function imageAddress(base: string, levelid: string, stamp: number | string | null): string {
  const clean = base.replace(/\/+$/, '');
  const url = `${clean}/level-${encodeURIComponent(levelid)}.jpg`;
  return stamp === null || stamp === '' ? url : `${url}?v=${encodeURIComponent(String(stamp))}`;
}

/** What `GET level/:id/image` answered: whether there is a picture, and a stamp that changes with it. */
export function imageStatusOf(data: unknown): { exists: boolean; stamp: string | null } | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (typeof d['exists'] !== 'boolean') return null;
  const last = d['lastupdated'];
  const parsed = typeof last === 'string' ? Date.parse(last) : NaN;
  return { exists: d['exists'], stamp: Number.isNaN(parsed) ? null : String(parsed) };
}

/** The error a conversion raises: `reason` says whether the file could not be read or came out too large. */
export class ImageConversionError extends Error {
  constructor(readonly reason: 'unreadable' | 'too-big') {
    super(reason);
  }
}

/**
 * A JPEG of the picture: drawn on white (a PNG or WebP with transparency would otherwise turn black), at most `IMAGE_MAX_SIDE`
 * on its long side. Throws an `ImageConversionError`.
 */
export async function convertToJpeg(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageConversionError('unreadable');
  }
  try {
    const { width, height } = fittedSize(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new ImageConversionError('unreadable');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.type !== 'image/jpeg') throw new ImageConversionError('unreadable');
    if (blob.size > IMAGE_MAX_BYTES) throw new ImageConversionError('too-big');
    return blob;
  } finally {
    bitmap.close();
  }
}
