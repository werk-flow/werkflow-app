// check:changed scans supabase/tests/inventory_pagination.sql
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { z } from '@/lib/zod';
import { formatAvailableQuantity, inventoryStockFacts } from './stock-facts';

const tracked = { trackQuantity: true, globalMinimumStock: 0 };

describe('inventoryStockFacts', () => {
  test('Verfügbar subtracts every hold while planned demand is already unreserved', () => {
    expect(inventoryStockFacts(tracked, 10, 2, 4)).toEqual({
      availableQuantity: 6,
      plannedQuantity: 2,
      shortfallQuantity: 0,
      stockStatus: 'in_stock',
    });
  });

  test('unreserved planned demand above Verfügbar is the shortfall, as open demand above the stock', () => {
    // 6 on hand, 4 reserved: 2 free against 5 still planned without a reservation.
    expect(inventoryStockFacts(tracked, 6, 5, 4)).toMatchObject({
      availableQuantity: 2,
      plannedQuantity: 5,
      shortfallQuantity: 3,
      stockStatus: 'shortfall',
    });
    expect(inventoryStockFacts(tracked, 3, 5, 0).shortfallQuantity).toBe(2);
  });

  test('a fully reserved stock is neither a shortfall nor free', () => {
    expect(inventoryStockFacts(tracked, 6, 0, 6)).toMatchObject({
      availableQuantity: 0,
      shortfallQuantity: 0,
      stockStatus: 'in_stock',
    });
  });

  test('a shortfall outranks empty and low stock', () => {
    expect(inventoryStockFacts(tracked, 0, 2, 0).stockStatus).toBe('shortfall');
    expect(inventoryStockFacts({ trackQuantity: true, globalMinimumStock: 5 }, 2, 3, 0).stockStatus).toBe(
      'shortfall',
    );
  });

  test('decimal quantities compare as the database stores them, so rows agree with the SQL status', () => {
    expect(inventoryStockFacts(tracked, 0.3, 0.1 + 0.2, 0)).toMatchObject({
      availableQuantity: 0.3,
      shortfallQuantity: 0,
      stockStatus: 'in_stock',
    });
    expect(inventoryStockFacts(tracked, 0.3, 0, 0.1 + 0.2).availableQuantity).toBe(0);
    expect(
      inventoryStockFacts({ trackQuantity: true, globalMinimumStock: 0.3 }, 0.1 + 0.2, 0, 0).stockStatus,
    ).toBe('low_stock');
  });

  test('demand the stock covers keeps the stock status', () => {
    expect(inventoryStockFacts(tracked, 3, 3, 0).stockStatus).toBe('in_stock');
    expect(inventoryStockFacts(tracked, 0, 0, 0).stockStatus).toBe('out_of_stock');
    expect(inventoryStockFacts({ trackQuantity: true, globalMinimumStock: 5 }, 4, 1, 0).stockStatus).toBe(
      'low_stock',
    );
  });
});

describe('formatAvailableQuantity', () => {
  test('a shortfall reads as the missing quantity', () => {
    expect(formatAvailableQuantity({ availableQuantity: 1, shortfallQuantity: 2 }, 'piece')).toBe(
      'Fehlmenge 2 Stück',
    );
  });

  test('the smallest stored shortfall still reads as a shortfall', () => {
    const facts = inventoryStockFacts(tracked, 0.3, 0.301, 0);
    expect(facts.stockStatus).toBe('shortfall');
    expect(formatAvailableQuantity(facts, 'meter')).toBe('Fehlmenge 0,001 Meter');
  });

  test('a covered Verfügbar reads as the quantity', () => {
    expect(formatAvailableQuantity({ availableQuantity: 1.5, shortfallQuantity: 0 }, 'piece')).toBe(
      '1,5 Stück',
    );
    expect(formatAvailableQuantity({ availableQuantity: 0, shortfallQuantity: 0 }, 'piece')).toBe('0 Stück');
  });
});

test('an item without tracked stock never shows a shortfall', () => {
  const untracked = { trackQuantity: false, globalMinimumStock: 0 };
  // No stock rows and 4 planned: neither „Fehlmenge“ nor „Unterdeckt“.
  const facts = inventoryStockFacts(untracked, 0, 4, 0);
  expect(facts).toMatchObject({ availableQuantity: 0, shortfallQuantity: 0, stockStatus: 'in_stock' });
  expect(formatAvailableQuantity(facts, 'piece')).not.toContain('Fehlmenge');
});

// SQL asserts the lifecycle selection; these same cases pin its demand to the
// TypeScript row facts, so rows, summary and status filters cannot drift.
const demandSql = readFileSync(
  new URL('../../supabase/tests/inventory_pagination.sql', import.meta.url),
  'utf8',
);
const demandCases = z
  .array(
    z.object({
      name: z.string(),
      demand: z.number(),
      shortfall: z.number(),
      onHand: z.number().default(3),
      held: z.number().default(0),
      stockStatus: z.enum(['in_stock', 'shortfall']),
    }),
  )
  .parse(JSON.parse(demandSql.split('$inventory_demand_cases$')[1] ?? 'null'));

describe('the SQL lifecycle demand cases and TypeScript stock facts agree', () => {
  for (const c of demandCases) {
    test(c.name, () => {
      expect(inventoryStockFacts(tracked, c.onHand, c.demand, c.held)).toEqual({
        availableQuantity: c.onHand - c.held,
        plannedQuantity: c.demand,
        shortfallQuantity: c.shortfall,
        stockStatus: c.stockStatus,
      });
    });
  }
});
