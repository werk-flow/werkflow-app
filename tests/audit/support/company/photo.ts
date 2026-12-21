import { crc32, deflateSync } from 'node:zlib';

type Point = readonly [x: number, y: number];
type Colour = readonly [red: number, green: number, blue: number];

/** A pipe along its points, lit from the upper left; a later one lies in front. */
type Pipe = {
  along: readonly Point[];
  radius: number;
  colour: Colour;
  reaches: (x: number, y: number) => boolean;
};

function pipe(radius: number, colour: Colour, along: readonly Point[]): Pipe {
  const [across, down] = [along.map(([x]) => x), along.map(([, y]) => y)];
  // A shadow is a quarter wider than its pipe.
  const reach = radius * 1.25;
  const [left, right] = [Math.min(...across) - reach, Math.max(...across) + reach];
  const [top, bottom] = [Math.min(...down) - reach, Math.max(...down) + reach];
  return { along, radius, colour, reaches: (x, y) => x > left && x < right && y > top && y < bottom };
}

/** A photo drawn in code: a wall, the pipes before it, and a damp stain. */
type Scene = {
  /** The wall at a point; `grain` is a steady noise from 0 to 1. */
  wall: (x: number, y: number, grain: number) => Colour;
  pipes?: readonly Pipe[];
  stain?: { at: Point; radius: number };
};

const WIDTH = 480;
const HEIGHT = 360;

const scaled = (colour: Colour, by: number): Colour => [colour[0] * by, colour[1] * by, colour[2] * by];
const mixed = (from: Colour, to: Colour, share: number): Colour => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
];

/** The same noise on every run, so a photo never changes. */
const noise = (x: number, y: number): number => {
  const value = Math.sin(x * 12.9898 + y * 78.233) * 43_758.5453;
  return value - Math.floor(value);
};

/** Tiles with grout between them. */
const tiles =
  (size: number, tile: Colour, grout: Colour): Scene['wall'] =>
  (x, y, grain) =>
    x % size < 4 || y % size < 4
      ? grout
      : scaled(tile, 0.94 + 0.04 * grain + 0.06 * noise(Math.floor(x / size), Math.floor(y / size)));

const plaster =
  (colour: Colour): Scene['wall'] =>
  (x, y, grain) =>
    scaled(colour, 0.9 + 0.07 * grain + 0.05 * Math.sin(x / 37 + Math.sin(y / 23) * 2));

/** The nearest point of a pipe: how far off its centre, and whether towards the light. */
function offset(x: number, y: number, { along }: Pipe): { distance: number; lit: number } {
  let nearest = { distance: Infinity, lit: 0 };
  along.slice(1).forEach(([toX, toY], index) => {
    const [fromX, fromY] = along[index] ?? [toX, toY];
    const [dx, dy] = [toX - fromX, toY - fromY];
    const share = Math.min(1, Math.max(0, ((x - fromX) * dx + (y - fromY) * dy) / (dx * dx + dy * dy)));
    const [offX, offY] = [x - fromX - share * dx, y - fromY - share * dy];
    const distance = Math.hypot(offX, offY);
    if (distance < nearest.distance) nearest = { distance, lit: -(offX + offY) / Math.SQRT2 };
  });
  return nearest;
}

function colourAt(x: number, y: number, { wall, pipes = [], stain }: Scene): Colour {
  const grain = noise(x, y);
  let colour = wall(x, y, grain);
  if (stain) {
    const [dx, dy] = [x - stain.at[0], (y - stain.at[1]) * 1.4];
    const angle = Math.atan2(dy, dx);
    const edge = stain.radius * (1 + 0.13 * Math.sin(angle * 3) + 0.07 * Math.sin(angle * 7 + 1));
    const depth = Math.hypot(dx, dy) / edge;
    // Dried water leaves its darkest ring at the edge.
    if (depth < 1) colour = mixed(colour, [150, 112, 62], 0.2 + 0.5 * depth ** 6);
  }
  for (const part of pipes) {
    if (!part.reaches(x - 14, y - 12)) continue;
    const shadow = offset(x - 14, y - 12, part).distance / part.radius;
    if (shadow < 1.25) colour = scaled(colour, 0.62 + 0.3 * Math.max(0, shadow - 0.25));
  }
  for (const part of pipes) {
    if (!part.reaches(x, y)) continue;
    const { distance, lit } = offset(x, y, part);
    if (distance > part.radius) continue;
    const round = Math.sqrt(1 - (distance / part.radius) ** 2);
    const light = 0.35 + 0.5 * round + 0.35 * Math.max(0, lit / part.radius) * round;
    const gloss = Math.max(0, 1 - Math.abs(lit / part.radius - 0.45) * 6) * round;
    colour = mixed(scaled(part.colour, light * (0.95 + 0.07 * grain)), [255, 255, 250], gloss * 0.55);
  }
  // The flash lights the middle and leaves the corners dark.
  return scaled(colour, 1.06 - 0.5 * Math.hypot(x / WIDTH - 0.48, y / HEIGHT - 0.45) ** 1.6);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const frame = Buffer.alloc(8);
  frame.writeUInt32BE(data.length, 0);
  frame.writeUInt32BE(crc32(body), 4);
  return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)]);
}

function png(scene: Scene): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  // 8 bits each of red, green and blue.
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(HEIGHT * (1 + WIDTH * 3));
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++)
      rows.set(
        colourAt(x, y, scene).map((value) => Math.round(Math.min(255, Math.max(0, value)))),
        y * (1 + WIDTH * 3) + 1 + x * 3,
      );
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A quarter or half circle as points, in degrees clockwise from the right. */
const bend = ([x, y]: Point, radius: number, from: number, to: number): Point[] =>
  Array.from({ length: 13 }, (_, step) => {
    const angle = ((from + ((to - from) * step) / 12) * Math.PI) / 180;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });

const WHITE_TILES = tiles(88, [226, 226, 218], [150, 146, 138]);
const STEEL: Colour = [196, 202, 208];

/** A trap under a basin: the basin's drain, the bend that holds the water, and the pipe into the wall. */
const trap = (colour: Colour): readonly Pipe[] => [
  pipe(34, STEEL, [
    [40, 8],
    [390, 8],
  ]),
  pipe(17, colour, [
    [300, 190],
    [480, 190],
  ]),
  pipe(20, colour, [[180, 20], ...bend([225, 235], 45, 180, 0), ...bend([300, 220], 30, 180, 270)]),
  pipe(29, colour, [
    [180, 84],
    [180, 104],
  ]),
  pipe(29, colour, [
    [270, 226],
    [270, 246],
  ]),
  pipe(34, colour, [
    [446, 190],
    [452, 190],
  ]),
];

/** Three old risers in an open shaft, one with a branch to the flat. */
const RISERS: readonly Pipe[] = [
  pipe(
    33,
    [118, 112, 104],
    [
      [120, -20],
      [120, 380],
    ],
  ),
  pipe(
    15,
    [156, 104, 66],
    [
      [232, 212],
      [500, 212],
    ],
  ),
  pipe(
    20,
    [160, 112, 74],
    [
      [232, -20],
      [232, 380],
    ],
  ),
  pipe(
    20,
    [168, 160, 148],
    [
      [326, -20],
      [326, 380],
    ],
  ),
  pipe(
    28,
    [134, 92, 62],
    [
      [232, 198],
      [232, 226],
    ],
  ),
  pipe(
    7,
    [92, 96, 100],
    [
      [92, 96],
      [352, 96],
    ],
  ),
  pipe(
    7,
    [92, 96, 100],
    [
      [92, 306],
      [352, 306],
    ],
  ),
];

/** The photos of the running work by what they show. */
export const PHOTOS = {
  trapBefore: () =>
    png({ wall: WHITE_TILES, pipes: trap([150, 138, 112]), stain: { at: [262, 318], radius: 92 } }),
  trapAfter: () => png({ wall: WHITE_TILES, pipes: trap([214, 220, 226]) }),
  risers: () => png({ wall: plaster([172, 150, 128]), pipes: RISERS }),
  dampCeiling: () => png({ wall: plaster([232, 226, 212]), stain: { at: [250, 170], radius: 130 } }),
} as const;
