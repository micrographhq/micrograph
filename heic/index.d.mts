/** Whether these bytes start as a HEIC file does. */
export function isHeic(input: Uint8Array): boolean;
/** Whether this browser, on this device, has a decoder for a HEIC image. False for an image `heicToPng` can't read. */
export function canDecode(input: Uint8Array): Promise<boolean>;
/**
 * HEIC bytes in, an uncompressed PNG of every pixel out, with the same colour profile and orientation. It takes about three
 * bytes a pixel, so pass it to the engine and let it go. Rejects with `no HEIC decoder` if the browser or device has none.
 */
export function heicToPng(input: Uint8Array): Promise<Uint8Array<ArrayBuffer>>;
/**
 * HEIC bytes in, a JPEG out, upright and with the same colour profile. The engine makes it, and takes the options of
 * `engine.thumbnail` but for `format`. Without a size the image keeps its own, up to 4096 pixels a side. The decoder's
 * samples go straight to the engine, so this is faster than `heicToPng` and takes far less memory.
 */
export function heicToJpeg<Options>(
  input: Uint8Array, engine: { thumbnail(input: Uint8Array, options?: Options): Uint8Array },
  options?: Omit<Options, 'format'> & { format?: 'jpeg' },
): Promise<Uint8Array>;
