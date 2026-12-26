import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { News } from '../core/news/news';
import { NewsBadge } from './news-badge';

describe('NewsBadge (D160)', () => {
  function render(count: number): HTMLElement {
    TestBed.configureTestingModule({
      imports: [NewsBadge],
      providers: [{ provide: News, useValue: { unseen: signal(count), badge: signal(`${count}`) } }],
    });
    const fixture = TestBed.createComponent(NewsBadge);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the number, and tells a screen reader what it counts', () => {
    const host = render(3);
    expect(host.querySelector('.badge')?.textContent).toBe('3');
    expect(host.querySelector('.badge')?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('.rt-visually-hidden')?.textContent).toBe('3 neu');
  });

  it('is not there when there is nothing new', () => {
    expect(render(0).textContent).toBe('');
  });
});
