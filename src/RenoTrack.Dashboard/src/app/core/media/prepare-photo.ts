/** Longest edge of an uploaded photo. Enough to see a crack in plaster at full screen. */
const MAX_EDGE = 2560;
const JPEG_QUALITY = 0.85;

/** A photo already this small is sent exactly as it is. */
const SEND_AS_IS_BYTES = 1.5 * 1024 * 1024;

/** The formats the server stores (D125). Anything else is converted here or refused. */
const STORED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** The browser could not read the file as a picture. */
export class UnreadablePhotoError extends Error {
  constructor() {
    super('The file is not a picture this browser can read.');
    this.name = 'UnreadablePhotoError';
  }
}

/**
 * Makes a photo from a phone fit to send over a building-site connection (review finding H11).
 *
 * A phone camera produces 4 to 12 MB per picture; scaled to 2560 px it is around half a megabyte and
 * still shows everything the office needs. The conversion also turns the iPhone's HEIC into a JPEG,
 * which every browser in the office can display.
 *
 * The orientation is applied while decoding, because the re-encoded file no longer carries the tag
 * that says which way up it is.
 */
export async function preparePhoto(file: File): Promise<File> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new UnreadablePhotoError();
  }

  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(picture.width, picture.height));

    if (scale === 1 && file.size <= SEND_AS_IS_BYTES && STORED_TYPES.includes(file.type)) {
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);

    const context = canvas.getContext('2d');
    if (!context) {
      throw new UnreadablePhotoError();
    }
    // JPEG has no transparency; without this a transparent PNG would turn black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY),
    );
    if (!blob) {
      throw new UnreadablePhotoError();
    }

    return new File([blob], `${baseName(file.name)}.jpg`, { type: 'image/jpeg' });
  } finally {
    picture.close();
  }
}

function baseName(name: string): string {
  return name.replace(/\.[^.]*$/, '') || 'foto';
}
