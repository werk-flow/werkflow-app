// The table primitive's number columns and sort heads (components/ui/table.tsx,
// components/ui/sortable-table-head.tsx).
import { useState } from 'react';

import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table';
import { SortableTableHead } from '@/components/ui/sortable-table-head';

const ROWS = [
  { name: 'Heizung', hours: 0 },
  { name: 'Bad', hours: null },
];

export function TableColumnsContractFixture() {
  const [direction, setDirection] = useState<'asc' | 'desc'>('asc');
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <Table>
        <TableHeader>
          <TableRow>
            <SortableTableHead
              label="Name"
              column="name"
              currentColumn="name"
              currentDirection={direction}
              onSort={() => setDirection(direction === 'asc' ? 'desc' : 'asc')}
            />
            <SortableTableHead
              label="Stunden"
              column="hours"
              currentColumn="name"
              currentDirection={direction}
              onSort={() => undefined}
            />
          </TableRow>
        </TableHeader>
        <TableBody>
          {ROWS.map((row) => (
            <TableRow key={row.name}>
              <TableCell>{row.name}</TableCell>
              <TableCell numeric>{row.hours}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </main>
  );
}
