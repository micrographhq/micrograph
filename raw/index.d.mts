/** Whether these bytes are a camera's RAW file. An ordinary TIFF is not. */
export function isRaw(input: Uint8Array): boolean;
/** RAW bytes in, the largest JPEG that the camera put in the file out, with the file's orientation. */
export function rawToJpeg(input: Uint8Array): Uint8Array<ArrayBuffer>;
