import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RenoTrackApi } from '../../core/api/renotrack-api';
import { PhotoGallery } from './photo-gallery';
import { inspectionPhotos } from './photo-source';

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

  /** Which tiles the fake viewport shows. All of them, unless a test scrolls. */
  let inView: (photoId: number) => boolean;
  const realObserver = window.IntersectionObserver;

  beforeEach(() => {
    inView = () => true;
    window.IntersectionObserver = class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element): void {
        if (inView(Number((target as HTMLElement).dataset['photo']))) {
          this.callback(
            [{ target, isIntersecting: true } as unknown as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
        }
      }
      unobserve(): void {
        // Nothing to forget: the fake reports each tile once, when it is observed.
      }
      disconnect(): void {
        // As above.
      }
    } as unknown as typeof IntersectionObserver;
  });

  function render(count = 3): void {
    TestBed.configureTestingModule({
      imports: [PhotoGallery],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PhotoGallery);
    fixture.componentRef.setInput('source', inspectionPhotos(TestBed.inject(RenoTrackApi), 5));
    fixture.componentRef.setInput('photoCount', count);
    fixture.detectChanges();
  }

  function answer(list = photos, failing: number[] = []): void {
    http.expectOne('/api/v1/inspections/5/photos').flush(list);
    fixture.detectChanges();
    answerFiles(list, failing);
  }

  function answerFiles(list: typeof photos, failing: number[] = []): void {
    for (const photo of list) {
      const request = http.expectOne(`/api/v1/inspections/5/photos/${photo.id}/thumbnail`);
      if (failing.includes(photo.id)) {
        request.flush(null, { status: 404, statusText: 'Not Found' });
      } else {
        request.flush(new Blob(['x'], { type: 'image/jpeg' }));
      }
    }
    fixture.detectChanges();
  }

  /** The full-size pictures the viewer asks for: the one shown and its neighbours. */
  function answerViewer(...ids: number[]): void {
    for (const id of ids) {
      http.expectOne(`/api/v1/inspections/5/photos/${id}/file`).flush(new Blob(['full'], { type: 'image/jpeg' }));
    }
    fixture.detectChanges();
  }

  afterEach(() => {
    http.verify();
    window.IntersectionObserver = realObserver;
  });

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
    answerViewer(11, 12, 13);
    expect(host().querySelector('.viewer__image')?.getAttribute('src')).toMatch(/^blob:/);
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

  it('fetches only the new picture when a photo is added on the page', () => {
    render(1);
    answer([photos[0]]);

    fixture.componentRef.setInput('photoCount', 2);
    fixture.detectChanges();
    http.expectOne('/api/v1/inspections/5/photos').flush(photos.slice(0, 2));
    fixture.detectChanges();
    // `verify()` afterwards proves the first picture was not asked for a second time.
    answerFiles([photos[1]]);

    expect(host().querySelectorAll('.grid img').length).toBe(2);
  });

  it('loads full size only for what is looked at (D144)', () => {
    const many = [...photos, { id: 14, caption: null, uploadedAt: '2026-12-10T09:03:00Z' }];
    render(4);
    answer(many);

    (host().querySelectorAll('.thumb')[0] as HTMLButtonElement).click();
    fixture.detectChanges();

    // The first, the next, and the one before it, which wraps round. `verify()` proves 13 was not fetched.
    answerViewer(11, 12, 14);
  });

  it('gives the focus back to the thumbnail when the viewer closes', () => {
    render();
    document.body.appendChild(host());
    answer();
    const thumb = host().querySelectorAll('.thumb')[1] as HTMLButtonElement;
    thumb.focus();
    thumb.click();
    fixture.detectChanges();
    answerViewer(12, 13, 11);
    expect(document.activeElement).toBe(host().querySelector('.viewer'));

    (host().querySelector('.viewer__bar .viewer__button') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(document.activeElement).toBe(thumb);
    host().remove();
  });

  it('does not fetch a picture that is not in view (review finding H11)', () => {
    inView = (id) => id === 11;
    render();
    http.expectOne('/api/v1/inspections/5/photos').flush(photos);
    fixture.detectChanges();

    answerFiles([photos[0]]);

    expect(host().querySelectorAll('.thumb').length).toBe(3);
    expect(host().querySelectorAll('.grid img').length).toBe(1);
  });

  it('says so when there are no photos', () => {
    render(0);
    answer([]);

    expect(host().querySelector('.grid')).toBeNull();
    expect(host().textContent).toContain('Noch keine Fotos');
  });
});
