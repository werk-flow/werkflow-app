// The wholesalers WerkFlow can log in to, as data (werk-flow/werkflow-planning#756).
// The server calls only these addresses, over HTTPS with redirects off; an
// Admin never types one, which keeps server-side requests away from internal
// addresses. Adding a wholesaler is a data change here.
//
// Only made-up test wholesalers exist so far, on the reserved `.example`
// domain. They are offered outside production only, so a real organization
// never sees them; the real wholesalers join with their published addresses.

/** How a wholesaler's Open Masterdata login carries the customer number. */
type OmdLoginVariant = 'user_name' | 'customer_number' | 'both';

export type KnownWholesaler = {
  key: string;
  name: string;
  /** The IDS Connect shop address. */
  shopUrl: string;
  /** Open Masterdata, when the wholesaler offers it. */
  omd: {
    tokenUrl: string;
    productUrl: string;
    /** The interface version the wholesaler runs, such as `1.1.0`. */
    release: string;
    /** Data packages as one joined query value or as repeated parameters. */
    packageEncoding: 'joined' | 'repeated';
    loginVariant: OmdLoginVariant;
    scope: string;
  } | null;
  /** A made-up wholesaler for tests and staging, never offered in production. */
  testOnly: boolean;
};

const KNOWN_WHOLESALERS: readonly KnownWholesaler[] = [
  {
    key: 'nordrohr',
    name: 'Großhandel Nordrohr',
    shopUrl: 'https://shop.nordrohr.example/ids',
    omd: {
      tokenUrl: 'https://omd.nordrohr.example/oauth/token',
      productUrl: 'https://omd.nordrohr.example/api/v1/product',
      release: '1.1.0',
      packageEncoding: 'joined',
      loginVariant: 'user_name',
      scope: 'openMasterdata',
    },
    testOnly: true,
  },
  {
    key: 'westrohr',
    name: 'Großhandel Westrohr',
    shopUrl: 'https://shop.westrohr.example/ids-connect',
    omd: null,
    testOnly: true,
  },
];

type Environment = Readonly<Record<string, string | undefined>>;

/** The wholesalers this deployment offers, in display order. */
export function listKnownWholesalers(environment: Environment = process.env): readonly KnownWholesaler[] {
  const production = environment.VERCEL_ENV === 'production';
  return KNOWN_WHOLESALERS.filter((wholesaler) => !(production && wholesaler.testOnly));
}

/** The offered wholesaler with this key, or null for a key this deployment does not offer. */
export function findKnownWholesaler(
  key: string,
  environment: Environment = process.env,
): KnownWholesaler | null {
  return listKnownWholesalers(environment).find((wholesaler) => wholesaler.key === key) ?? null;
}
