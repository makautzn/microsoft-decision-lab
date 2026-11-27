import { describe, expect, it } from 'vitest';
import {
  areaPath,
  clampBox,
  curveBoxes,
  downsample,
  extent,
  interpolateAt,
  linePath,
  nearestIndex,
  niceTicks,
  overlapArea,
  placeBox,
  scaleLinear,
  sortedByX,
  spreadLabels,
  stepIndex,
  stepValueAt,
  truncateLabel,
  wrapLabel,
  type XYPoint,
} from '../../web/src/ui/viz/chartMath';

describe('niceTicks', () => {
  it('uses steps of 1, 2 or 5 times a power of ten', () => {
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(0, 7, 3)).toEqual([0, 5, 10]);
    expect(niceTicks(0, 1234567, 5)).toEqual([
      0, 200000, 400000, 600000, 800000, 1000000, 1200000, 1400000,
    ]);
  });

  it('covers the whole range, rounding outwards', () => {
    expect(niceTicks(3, 97, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    const ticks = niceTicks(0.13, 0.87, 6);
    expect(ticks[0]).toBeLessThanOrEqual(0.13);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(0.87);
  });

  it('handles negative ranges without negative zero', () => {
    expect(niceTicks(-5, 5, 5)).toEqual([-6, -4, -2, 0, 2, 4, 6]);
    const ticks = niceTicks(-1, 0, 5);
    expect(ticks).toEqual([-1, -0.8, -0.6, -0.4, -0.2, 0]);
    expect(Object.is(ticks[ticks.length - 1], 0)).toBe(true);
    expect(niceTicks(-300, -100, 3)).toEqual([-300, -200, -100]);
  });

  it('gives tiny ranges clean decimals', () => {
    expect(niceTicks(0, 0.0004, 5)).toEqual([0, 0.0001, 0.0002, 0.0003, 0.0004]);
    expect(niceTicks(0, 1, 11)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
  });

  it('widens a single value into a range', () => {
    expect(niceTicks(0, 0, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(3, 3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(niceTicks(-8, -8, 5)).toEqual([-12, -10, -8, -6, -4]);
  });

  it('copes with a count below two and with reversed or invalid input', () => {
    expect(niceTicks(0, 7, 0)).toEqual([0, 5, 10]);
    expect(niceTicks(0, 7, 1)).toEqual([0, 5, 10]);
    expect(niceTicks(0, 7, Number.NaN)).toEqual(niceTicks(0, 7, 5));
    expect(niceTicks(1, 0, 5)).toEqual(niceTicks(0, 1, 5));
    expect(niceTicks(0, Number.POSITIVE_INFINITY)).toEqual([]);
    expect(niceTicks(Number.NaN, 1)).toEqual([]);
  });

  it('stays strictly increasing and close to the requested count', () => {
    for (const [min, max, count] of [
      [0, 1, 4],
      [0, 0.37, 6],
      [12, 4800, 7],
      [-0.002, 0.009, 5],
      [1e-7, 3e-7, 5],
      [1e9, 4.5e9, 5],
    ] as const) {
      const ticks = niceTicks(min, max, count);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.length).toBeLessThanOrEqual(count + 3);
      expect(ticks[0]).toBeLessThanOrEqual(min);
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(max);
      ticks.slice(1).forEach((tick, index) => expect(tick).toBeGreaterThan(ticks[index] as number));
    }
  });
});

describe('scaleLinear', () => {
  it('maps the domain onto the range without clamping', () => {
    const scale = scaleLinear([0, 10], [0, 100]);
    expect(scale(5)).toBe(50);
    expect(scale(15)).toBe(150);
    expect(scale(-1)).toBe(-10);
  });

  it('supports a reversed range, as an SVG y axis needs', () => {
    expect(scaleLinear([0, 1], [200, 0])(0.25)).toBe(150);
  });

  it('maps a zero-width domain to the middle of the range', () => {
    const scale = scaleLinear([3, 3], [10, 30]);
    expect(scale(3)).toBe(20);
    expect(scale(99)).toBe(20);
  });

  it('lets NaN through instead of inventing a position', () => {
    expect(scaleLinear([0, 1], [0, 10])(Number.NaN)).toBeNaN();
  });
});

describe('linePath and areaPath', () => {
  const sx = scaleLinear([0, 1], [0, 100]);
  const sy = scaleLinear([0, 1], [100, 0]);
  const points: XYPoint[] = [
    { x: 0, y: 0 },
    { x: 0.5, y: 1 },
    { x: 1, y: 0.5 },
  ];

  it('draws straight segments', () => {
    expect(linePath(points, sx, sy, 'linear')).toBe('M0 100 L50 0 L100 50');
  });

  it('holds each value until the next x in step-after mode', () => {
    expect(linePath(points, sx, sy, 'step-after')).toBe('M0 100 H50 V0 H100 V50');
  });

  it('rounds to two decimals', () => {
    const path = linePath(
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      scaleLinear([0, 3], [0, 100]),
      scaleLinear([0, 1], [10, 0]),
    );
    expect(path).toBe('M0 10 L33.33 0');
  });

  it('breaks the line at points that are not finite', () => {
    const broken = [points[0], { x: 0.25, y: Number.NaN }, points[1], points[2]] as XYPoint[];
    expect(linePath(broken, sx, sy)).toBe('M0 100 M50 0 L100 50');
    const infinite = [points[0], { x: Number.POSITIVE_INFINITY, y: 0.5 }, points[2]] as XYPoint[];
    expect(linePath(infinite, sx, sy)).toBe('M0 100 M100 50');
  });

  it('returns an empty path when nothing can be drawn', () => {
    expect(linePath([], sx, sy)).toBe('');
    expect(linePath([{ x: Number.NaN, y: 1 }], sx, sy)).toBe('');
    expect(areaPath([], sx, sy, 100)).toBe('');
  });

  it('closes the area down to the baseline', () => {
    expect(areaPath(points, sx, sy, 100)).toBe('M0 100 L0 100 L50 0 L100 50 L100 100 Z');
    expect(areaPath(points, sx, sy, 100, 'step-after')).toBe(
      'M0 100 L0 100 H50 V0 H100 V50 L100 100 Z',
    );
  });

  it('gives each unbroken run its own area and skips a lone point', () => {
    const broken = [points[0], { x: 0.25, y: Number.NaN }, points[1], points[2]] as XYPoint[];
    expect(areaPath(broken, sx, sy, 100)).toBe('M50 100 L50 0 L100 50 L100 100 Z');
    expect(areaPath([points[0] as XYPoint], sx, sy, 100)).toBe('');
  });
});

describe('nearestIndex and stepIndex', () => {
  const xs = [0, 1, 2, 4, 8];

  it('finds the closest value, with ties going to the lower index', () => {
    expect(nearestIndex(xs, 2)).toBe(2);
    expect(nearestIndex(xs, 2.9)).toBe(2);
    expect(nearestIndex(xs, 3.1)).toBe(3);
    expect(nearestIndex(xs, 3)).toBe(2);
    expect(nearestIndex(xs, 6)).toBe(3);
    expect(nearestIndex(xs, 6.1)).toBe(4);
  });

  it('clamps to the ends', () => {
    expect(nearestIndex(xs, -5)).toBe(0);
    expect(nearestIndex(xs, 100)).toBe(4);
    expect(nearestIndex(xs, Number.NEGATIVE_INFINITY)).toBe(0);
    expect(nearestIndex(xs, Number.POSITIVE_INFINITY)).toBe(4);
    expect(nearestIndex([5], 123)).toBe(0);
  });

  it('returns -1 when there is nothing to find', () => {
    expect(nearestIndex([], 1)).toBe(-1);
    expect(nearestIndex(xs, Number.NaN)).toBe(-1);
  });

  it('lands on one of the duplicates when x repeats', () => {
    const repeated = [0, 1, 1, 1, 2];
    expect(repeated[nearestIndex(repeated, 1)]).toBe(1);
  });

  it('finds the last value at or below x', () => {
    const grid = [0, 0.5, 1];
    expect(stepIndex(grid, -1)).toBe(-1);
    expect(stepIndex(grid, 0)).toBe(0);
    expect(stepIndex(grid, 0.7)).toBe(1);
    expect(stepIndex(grid, 1)).toBe(2);
    expect(stepIndex(grid, 5)).toBe(2);
    expect(stepIndex([], 1)).toBe(-1);
  });
});

describe('downsample', () => {
  it('returns the input itself when it already fits', () => {
    const items = [1, 2, 3];
    expect(downsample(items, 3)).toBe(items);
    expect(downsample(items, 10)).toBe(items);
  });

  it('keeps the first and last item and spaces the rest evenly', () => {
    const items = Array.from({ length: 100 }, (_, index) => index);
    expect(downsample(items, 10)).toEqual([0, 11, 22, 33, 44, 55, 66, 77, 88, 99]);
    expect(downsample([0, 1, 2, 3, 4, 5, 6], 3)).toEqual([0, 3, 6]);
    expect(downsample(items, 2)).toEqual([0, 99]);
  });

  it('stays strictly increasing for awkward sizes', () => {
    const items = Array.from({ length: 1003 }, (_, index) => index);
    const picked = downsample(items, 25);
    expect(picked).toHaveLength(25);
    expect(picked[0]).toBe(0);
    expect(picked[24]).toBe(1002);
    picked
      .slice(1)
      .forEach((value, index) => expect(value).toBeGreaterThan(picked[index] as number));
  });

  it('handles a budget of one or less', () => {
    expect(downsample([1, 2, 3], 1)).toEqual([1]);
    expect(downsample([1, 2, 3], 0)).toEqual([]);
    expect(downsample([1, 2, 3], Number.NaN)).toEqual([]);
  });
});

describe('extent', () => {
  it('finds the smallest and largest value', () => {
    expect(extent([3, 1, 2])).toEqual([1, 3]);
    expect(extent([4])).toEqual([4, 4]);
    expect(extent(new Set([-2, 9]))).toEqual([-2, 9]);
  });

  it('ignores values that are not finite', () => {
    expect(extent([Number.NaN, 5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2])).toEqual([
      2, 5,
    ]);
  });

  it('falls back to 0..1 when there is nothing to measure', () => {
    expect(extent([])).toEqual([0, 1]);
    expect(extent([Number.NaN, Number.POSITIVE_INFINITY])).toEqual([0, 1]);
  });
});

describe('reading values off a curve', () => {
  const curve: XYPoint[] = [
    { x: 0, y: 0 },
    { x: 1, y: 10 },
    { x: 2, y: 20 },
  ];

  it('keeps sorted points as they are and sorts the rest without losing ties', () => {
    expect(sortedByX(curve)).toBe(curve);
    const unsorted: XYPoint[] = [
      { x: 2, y: 1 },
      { x: 0, y: 2 },
      { x: 2, y: 3 },
      { x: Number.NaN, y: 4 },
    ];
    expect(sortedByX(unsorted).map((point) => point.y)).toEqual([2, 1, 3]);
  });

  it('interpolates along a polyline and says nothing outside it', () => {
    expect(interpolateAt(curve, 0.5)).toBe(5);
    expect(interpolateAt(curve, 0)).toBe(0);
    expect(interpolateAt(curve, 1)).toBe(10);
    expect(interpolateAt(curve, 2)).toBe(20);
    expect(interpolateAt(curve, -1)).toBeUndefined();
    expect(interpolateAt(curve, 3)).toBeUndefined();
    expect(interpolateAt([], 0)).toBeUndefined();
  });

  it('holds the previous value for a step-after line', () => {
    const steps: XYPoint[] = [
      { x: 0, y: 1 },
      { x: 0.5, y: 0.8 },
      { x: 1, y: 0.4 },
    ];
    expect(stepValueAt(steps, 0.25)).toBe(1);
    expect(stepValueAt(steps, 0.5)).toBe(0.8);
    expect(stepValueAt(steps, 0.99)).toBe(0.8);
    expect(stepValueAt(steps, 1)).toBe(0.4);
    expect(stepValueAt(steps, 1.5)).toBeUndefined();
    expect(stepValueAt(steps, -1)).toBeUndefined();
  });
});

describe('label layout', () => {
  it('leaves labels that do not collide where they are, in input order', () => {
    expect(
      spreadLabels(
        [
          { y: 80, height: 12 },
          { y: 20, height: 12 },
        ],
        0,
        100,
      ),
    ).toEqual([80, 20]);
  });

  it('pushes colliding labels apart evenly around where they wanted to be', () => {
    expect(
      spreadLabels(
        [
          { y: 50, height: 12 },
          { y: 52, height: 12 },
        ],
        0,
        100,
      ),
    ).toEqual([44, 58]);
    expect(
      spreadLabels(
        [
          { y: 50, height: 10 },
          { y: 50, height: 10 },
          { y: 50, height: 10 },
        ],
        0,
        100,
      ),
    ).toEqual([38, 50, 62]);
  });

  it('keeps labels inside the bounds, even when they cannot all fit', () => {
    expect(spreadLabels([{ y: 2, height: 12 }], 0, 100)).toEqual([6]);
    expect(spreadLabels([{ y: 99, height: 12 }], 0, 100)).toEqual([94]);
    const crowded = spreadLabels(
      [
        { y: 10, height: 12 },
        { y: 10, height: 12 },
        { y: 10, height: 12 },
      ],
      0,
      20,
    );
    expect(crowded).toEqual([6, 20, 34]);
  });

  it('wraps words greedily and marks what it had to cut', () => {
    expect(wrapLabel('Precision stays high', 10)).toEqual(['Precision', 'stays high']);
    expect(wrapLabel('Chance', 18)).toEqual(['Chance']);
    expect(wrapLabel('one two three four five six', 7, 2)).toEqual(['one two', 'three…']);
    expect(wrapLabel('Supercalifragilistic', 8, 2)).toEqual(['Superca…']);
    expect(wrapLabel('   ', 8)).toEqual([]);
  });

  it('truncates to a maximum length', () => {
    expect(truncateLabel('abc', 5)).toBe('abc');
    expect(truncateLabel('abcdefghij', 5)).toBe('abcd…');
    expect(truncateLabel('abc def', 4)).toBe('abc…');
  });
});

describe('placing boxes', () => {
  const bounds = { x: 0, y: 0, width: 100, height: 100 };

  it('measures overlap', () => {
    expect(
      overlapArea({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }),
    ).toBe(25);
    expect(
      overlapArea({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 10, height: 10 }),
    ).toBe(0);
  });

  it('moves a box inside the bounds', () => {
    expect(clampBox({ x: -5, y: 90, width: 20, height: 20 }, bounds)).toEqual({
      x: 0,
      y: 80,
      width: 20,
      height: 20,
    });
    expect(clampBox({ x: 10, y: 10, width: 200, height: 200 }, bounds)).toMatchObject({
      x: 0,
      y: 0,
    });
  });

  it('takes the first candidate that is free and keeps its extra properties', () => {
    const occupied = [{ x: 0, y: 0, width: 50, height: 50 }];
    const picked = placeBox(
      [
        { x: 10, y: 10, width: 20, height: 10, anchor: 'start' as const },
        { x: 60, y: 10, width: 20, height: 10, anchor: 'end' as const },
      ],
      occupied,
      bounds,
    );
    expect(picked).toEqual({ x: 60, y: 10, width: 20, height: 10, anchor: 'end' });
  });

  it('shifts a candidate that sticks out of the bounds', () => {
    expect(placeBox([{ x: 90, y: 10, width: 20, height: 10 }], [], bounds)).toMatchObject({
      x: 80,
      y: 10,
    });
  });

  it('falls back to the candidate with the least overlap', () => {
    const occupied = [{ x: 0, y: 0, width: 50, height: 100 }];
    const picked = placeBox(
      [
        { x: 10, y: 10, width: 20, height: 10 },
        { x: 40, y: 10, width: 20, height: 10 },
      ],
      occupied,
      bounds,
    );
    expect(picked).toMatchObject({ x: 40, y: 10 });
    expect(placeBox([], occupied, bounds)).toBeUndefined();
  });
});

describe('keeping labels off a curve', () => {
  const plot = { x: 0, y: 0, width: 60, height: 40 };
  const same = (value: number): number => value;

  it('covers a line with a box per narrow column, as tall as the line is inside it', () => {
    const boxes = curveBoxes(
      [
        {
          drawn: [
            { x: 0, y: 0 },
            { x: 12, y: 12 },
          ],
          step: false,
        },
      ],
      same,
      same,
      plot,
    );
    expect(boxes).toEqual([
      { x: -2, y: -2, width: 10, height: 10 },
      { x: 4, y: 4, width: 10, height: 10 },
    ]);
  });

  it('follows a step line along the level and then up the rise', () => {
    const boxes = curveBoxes(
      [
        {
          drawn: [
            { x: 0, y: 30 },
            { x: 12, y: 10 },
          ],
          step: true,
        },
      ],
      same,
      same,
      plot,
    );
    expect(boxes).toEqual([
      { x: -2, y: 28, width: 10, height: 4 },
      { x: 4, y: 28, width: 10, height: 4 },
      { x: 10, y: 8, width: 10, height: 24 },
    ]);
  });

  it('leaves a gap where a point is not finite', () => {
    const boxes = curveBoxes(
      [
        {
          drawn: [
            { x: 0, y: 10 },
            { x: 12, y: 10 },
            { x: 18, y: Number.NaN },
            { x: 24, y: 10 },
            { x: 36, y: 10 },
          ],
          step: false,
        },
      ],
      same,
      same,
      plot,
    );
    expect(boxes.map((box) => box.x + 2)).toEqual([0, 6, 24, 30]);
  });

  it('counts only the part of a line that lies inside the plot', () => {
    const across = {
      drawn: [
        { x: -30, y: 20 },
        { x: 90, y: 20 },
      ],
      step: false,
    };
    const above = {
      drawn: [
        { x: 0, y: -50 },
        { x: 60, y: -50 },
      ],
      step: false,
    };
    expect(curveBoxes([across], same, same, plot)).toHaveLength(10);
    expect(curveBoxes([above], same, same, plot)).toEqual([]);
  });

  it('steers a label to the free side of the curve', () => {
    const square = { x: 0, y: 0, width: 100, height: 100 };
    const diagonal = {
      drawn: [
        { x: 0, y: 100 },
        { x: 100, y: 0 },
      ],
      step: false,
    };
    const onTheCurve = { x: 45, y: 45, width: 10, height: 10 };
    const inTheCorner = { x: 5, y: 5, width: 10, height: 10 };
    expect(placeBox([onTheCurve, inTheCorner], [], square)).toEqual(onTheCurve);
    expect(
      placeBox([onTheCurve, inTheCorner], curveBoxes([diagonal], same, same, square), square),
    ).toEqual(inTheCorner);
  });
});
