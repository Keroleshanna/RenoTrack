import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { NewsDto } from '../../core/api/contracts';
import { News } from '../../core/news/news';
import { NewsPanel } from './news-panel';

describe('NewsPanel (D160)', () => {
  it('links each entry to its work, marks the new ones and says they were seen', () => {
    const news: NewsDto = {
      asOf: '2026-12-26T02:00:00Z',
      unseen: 1,
      unseenLeads: 0,
      unseenAcceptances: 1,
      items: [
        { kind: 'AngebotAccepted', entityId: 5, customerName: 'Erika', reference: 'ANG-2026-00005', occurredAt: '2026-12-26T01:00:00Z', isNew: true },
        { kind: 'NewLead', entityId: 5, customerName: 'Max', reference: null, occurredAt: '2026-12-25T01:00:00Z', isNew: false },
      ],
    };
    const markSeen = jasmine.createSpy('markSeen');
    TestBed.configureTestingModule({
      imports: [NewsPanel],
      providers: [provideRouter([]), { provide: News, useValue: { unseen: signal(1), load: () => of(news), markSeen } }],
    });
    const fixture = TestBed.createComponent(NewsPanel);
    fixture.detectChanges();

    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a'));
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/angebote/5', '/leads/5']);
    expect(links.map((link) => link.querySelector('.new') !== null)).toEqual([true, false]);
    expect(markSeen).toHaveBeenCalledOnceWith(news);
  });
});
