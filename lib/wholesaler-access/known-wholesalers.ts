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

/** The IDS Connect login fields: customer number, user name and password. */
type IdsLoginField = 'kndnr' | 'name_kunde' | 'pw_kunde';

/**
 * How a basket line's net price reads: the line's total, as the interface's
 * own example shows, or the price of the line's PriceBasis units. Shops
 * differ, so each test access confirms it.
 */
export type IdsNetPriceReading = 'line_total' | 'per_price_basis';

export type KnownWholesaler = {
  key: string;
  name: string;
  /** IDS Connect, the shop the office opens from WerkFlow. */
  ids: {
    /** The address the opening form posts to. */
    shopUrl: string;
    /** The login fields the shop's `LI` answer asks for, recorded when the wholesaler is added. */
    loginFields: readonly IdsLoginField[];
    /**
     * Whether WerkFlow fills in the password (`pw_kunde`). Without it the shop
     * shows its own login and WerkFlow keeps no password for it (owner,
     * werk-flow/werkflow-planning#15, Owner queue 7 and 10).
     */
    postPassword: boolean;
    netPrice: IdsNetPriceReading;
  };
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
    ids: {
      shopUrl: 'https://shop.nordrohr.example/ids',
      loginFields: ['kndnr', 'name_kunde', 'pw_kunde'],
      postPassword: true,
      netPrice: 'line_total',
    },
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
    // Its shop asks for the password on its own login page.
    ids: {
      shopUrl: 'https://shop.westrohr.example/ids-connect',
      loginFields: ['name_kunde', 'pw_kunde'],
      postPassword: false,
      netPrice: 'line_total',
    },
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

/** Whether this deployment offers a wholesaler that answers with prices (Open Masterdata). */
export function offersWholesalerPrices(environment: Environment = process.env): boolean {
  return listKnownWholesalers(environment).some((wholesaler) => wholesaler.omd !== null);
}

/** The offered wholesaler with this key, or null for a key this deployment does not offer. */
export function findKnownWholesaler(
  key: string,
  environment: Environment = process.env,
): KnownWholesaler | null {
  return listKnownWholesalers(environment).find((wholesaler) => wholesaler.key === key) ?? null;
}

/**
 * Whether a connection to the wholesaler keeps a password: WerkFlow fills it
 * into the shop's login, or the wholesaler's Open Masterdata service logs in
 * with it. Elsewhere no password is stored.
 */
export function wholesalerNeedsPassword(wholesaler: KnownWholesaler): boolean {
  return (
    wholesaler.omd !== null ||
    (wholesaler.ids.postPassword && wholesaler.ids.loginFields.includes('pw_kunde'))
  );
}

/** How the wholesaler's basket prices read; a wholesaler this deployment does not offer reads as the line's total. */
export function idsNetPriceReading(key: string, environment: Environment = process.env): IdsNetPriceReading {
  return findKnownWholesaler(key, environment)?.ids.netPrice ?? 'line_total';
}
