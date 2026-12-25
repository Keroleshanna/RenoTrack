import { UnreadablePhotoError, preparePhoto } from './prepare-photo';

describe('preparePhoto', () => {
  async function picture(width: number, height: number, type = 'image/png'): Promise<File> {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.fillRect(0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type));
    return new File([blob!], 'Bad vorher.png', { type });
  }

  it('sends a small picture unchanged', async () => {
    const file = await picture(400, 300);
    expect(await preparePhoto(file)).toBe(file);
  });

  it('scales a camera-sized picture down to a JPEG, keeping its proportions and name', async () => {
    const prepared = await preparePhoto(await picture(4000, 3000));

    expect(prepared.type).toBe('image/jpeg');
    expect(prepared.name).toBe('Bad vorher.jpg');
    const result = await createImageBitmap(prepared);
    expect([result.width, result.height]).toEqual([2560, 1920]);
  });

  it('refuses a file that is not a picture', async () => {
    const file = new File(['%PDF-1.7'], 'rechnung.jpg', { type: 'image/jpeg' });
    await expectAsync(preparePhoto(file)).toBeRejectedWithError(UnreadablePhotoError);
  });
});
