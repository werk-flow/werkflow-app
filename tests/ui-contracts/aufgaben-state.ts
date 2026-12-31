declare global {
  interface Window {
    uiContractAufgaben: {
      /** Reads of the own personnel actions, one per mounted section. */
      ownActionReads: number;
      switchOrg?: (org: string) => void;
      /** Answers the held overview read; null until the page asked for it. */
      releaseOverview: (() => void) | null;
    };
  }
}

// Its own file: the own-actions read also counts in fixtures without the Aufgaben page.
window.uiContractAufgaben = { ownActionReads: 0, releaseOverview: null };

export {};
