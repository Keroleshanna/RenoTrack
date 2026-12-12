import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PhotoGallery } from './photo-gallery';

describe('PhotoGallery', () => {
  let fixture: ComponentFixture<PhotoGallery>;
  let http: HttpTestingController;

  const photos = [
    { id: 11, caption: 'Bad vorher', uploadedAt: '2026-12-10T09:00:00Z' },
    { id: 12, caption: null, uploadedAt: '2026-12-10T09:01:00Z' },
    { id: 13, caption: null, uploadedAt: '2026-12-10T09:02:00Z' },
  ];

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function render(count = 3): void {
    TestBed.configureTestingModule({
      imports: [PhotoGallery],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PhotoGallery);
    fixture.componentRef.setInput('inspectionId', 5);
    fixture.componentRef.setInput('photoCount', count);
    fixture.detectChanges();
  }

  function answer(list = photos, failing: number[] = []): void {
    http.expectOne('/api/v1/inspections/5/photos').flush(list);
    for (const photo of list) {
      const request = http.expectOne(`/api/v1/inspections/5/photos/${photo.id}/file`);
      if (failing.includes(photo.id)) {
        request.flush(null, { status: 404, statusText: 'Not Found' });
      } else {
        request.flush(new Blob(['x'], { type: 'image/jpeg' }));
      }
    }
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('shows one thumbnail per photo, fetched with the session rather than linked', () => {
    render();
    answer();

    const images = host().querySelectorAll('.grid img');
    expect(images.length).toBe(3);
    images.forEach((img) => expect(img.getAttribute('src')).toMatch(/^blob:/));
  });

  it('opens the viewer on a click and pages forward, backward and round the end', () => {
    render();
    answer();

    (host().querySelectorAll('.thumb')[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host().querySelector('.viewer__position')?.textContent).toContain('1');
    expect(host().querySelector('.viewer__meta')?.textContent).toContain('Bad vorher');

    const viewer = host().querySelector('.viewer') as HTMLElement;
    viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    fixture.detectChanges();
    expect(host().querySelector('.viewer__position')?.textContent?.trim()).toMatch(/^3/);

    viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();
    expect(host().querySelector('.viewer__position')?.textContent?.trim()).toMatch(/^1/);

    viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(host().querySelector('.viewer')).toBeNull();
  });

  it('shows the other photos when one picture is missing', () => {
    render();
    answer(photos, [12]);

    expect(host().querySelectorAll('.grid img').length).toBe(2);
    expect(host().querySelectorAll('.thumb__missing').length).toBe(1);
  });

  it('reloads when a photo is added on the page', () => {
    render(1);
    answer([photos[0]]);

    fixture.componentRef.setInput('photoCount', 2);
    fixture.detectChanges();
    answer(photos.slice(0, 2));

    expect(host().querySelectorAll('.grid img').length).toBe(2);
  });

  it('says so when there are no photos', () => {
    render(0);
    answer([]);

    expect(host().querySelector('.grid')).toBeNull();
    expect(host().textContent).toContain('Noch keine Fotos');
  });
});
