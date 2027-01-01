import { expect, test } from 'bun:test';
import { askForBetterPhoto } from './customer-messages';
import { PHOTO_MOTIFS } from './customer-motifs';

test('a dark photo asks for more light, a reflecting one for another angle and never for light', () => {
  for (const motif of Object.values(PHOTO_MOTIFS).flat()) {
    expect(askForBetterPhoto(motif, 'zu_dunkel'), motif.title).toContain('mit mehr Licht');
    const reflecting = askForBetterPhoto(motif, 'spiegelt');
    expect(reflecting, motif.title).toContain('von der Seite');
    expect(reflecting, motif.title).not.toContain('Licht');
  }
});
