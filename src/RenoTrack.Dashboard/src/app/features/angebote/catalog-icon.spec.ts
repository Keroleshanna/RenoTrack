import { catalogIcon } from './catalog-icon';

describe('catalogIcon', () => {
  const pictures = {
    'Alte Fliesen entfernen': 'hammer',
    'Wandfliesen verlegen': 'wallTiles',
    Bodenfliesen: 'floorTiles',
    'Fliesen verfugen': 'grid',
    'Bauschutt entsorgen': 'container',
    Türzarge: 'door',
    'Wände streichen': 'roller',
    Sonderposten: 'tile',
  } as const;

  for (const [title, icon] of Object.entries(pictures)) {
    it(`draws "${title}" as ${icon}`, () => expect(catalogIcon(title)).toBe(icon));
  }
});
