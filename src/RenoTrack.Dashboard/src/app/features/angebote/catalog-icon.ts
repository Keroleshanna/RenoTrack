import { IconName } from '../../shared/ui/icons';

/**
 * Pictures for the trades a renovation company quotes, found by a word in the title. The first match
 * wins, so the narrower words stand first: "Badfliesen entfernen" is demolition, not tiling.
 *
 * Only a help for the eye. The title always stands beneath it, and anything unknown gets a neutral tile.
 */
const PICTURES: readonly (readonly [RegExp, IconName])[] = [
  [/container|entsorg|schutt/, 'container'],
  [/abriss|abbruch|abbrech|demont|entfern|rückbau|ausbau|stemm/, 'hammer'],
  [/einricht|gerüst|baustell/, 'crane'],
  [/abdicht|dicht|sanitär|wasser|rohr|dusch|wanne|\bwc\b|armatur/, 'drop'],
  [/verfug|\bfug|silikon/, 'grid'],
  [/wandflies|mosaik/, 'wallTiles'],
  [/bodenflies|estrich|naturstein/, 'floorTiles'],
  [/profil|sockel|leiste|schiene/, 'profile'],
  [/trocken|gips|rigips|decke abh|ständer|dämm/, 'panels'],
  [/\btür|zarge/, 'door'],
  [/fenster|glas/, 'window'],
  [/holz|parkett|laminat|vinyl|diele/, 'planks'],
  [/streich|maler|anstrich|lackier|tapezier|tapete|spachtel|putz|farbe/, 'roller'],
  [/elektr|steckdose|kabel|leuchte|lampe|schalter/, 'bolt'],
  [/heiz|therme|kamin/, 'flame'],
  [/flies|platte/, 'wallTiles'],
];

export function catalogIcon(title: string): IconName {
  const words = title.toLocaleLowerCase('de');
  return PICTURES.find(([pattern]) => pattern.test(words))?.[1] ?? 'tile';
}
