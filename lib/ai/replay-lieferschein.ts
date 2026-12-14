// The synthetic Lieferschein the replay extractor reads (lib/ai/replay.ts): two lines of a
// wholesaler's delivery, one of them a pack. Each recorded extraction starts from it.
export const LIEFERSCHEIN = {
  lieferant: 'GC Großhandel Stuttgart',
  lieferscheinnummer: 'LS-2026-1187',
  datum: '2026-11-20',
  positionen: [
    {
      artikelnummer: 'GC-15015',
      ean: '4012345000158',
      beschreibung: 'Kupferrohr 15 x 1 mm, Stange 5 m',
      menge: 4,
      einheit: 'Stange',
      packungsinhalt: null,
    },
    {
      artikelnummer: 'GC-22090',
      ean: null,
      beschreibung: 'Pressfitting Bogen 90° 22 mm',
      menge: 2,
      einheit: 'VE',
      packungsinhalt: 10,
    },
  ],
  weiterePositionen: 0,
};
