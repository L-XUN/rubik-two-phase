# rubik-two-phase

A Rubik's cube solver in one TypeScript file: Kociemba's two-phase algorithm with move and
pattern-database tables built at start-up, run as an IDA* search over both phases plus a
mirror search on the inverted cube, keeping whichever answer is shorter.

Entry for make.fun's [Build the best Rubik's Cube solver](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty.

## What it does

`main.ts` reads one scrambled cube per instance from `/input/<id>/cube.txt` (54 facelets,
Kociemba order U R F D L B) and writes a solving move string to `/output/<id>/solution.txt`
as `U`, `U2`, `U'`, `R`, `R2`, `R'`, …, separated by spaces, in the half-turn metric.

## How it works

- **Coordinates.** Corner orientation (2187), edge orientation (2048), the UD-slice edge
  combination (495) for phase 1; corner permutation (40320), the UD edge permutation (40320) and
  the slice-edge permutation (24) for phase 2.
- **Tables.** Move tables for each coordinate, and pattern databases by breadth-first search
  from the solved state: `twist × slice`, `flip × slice`, `corners × slice-perm`,
  `UD-edges × slice-perm`. Built once at start-up in about half a second.
- **Search.** Phase-1 solutions are enumerated by growing depth, each one completed by the
  shortest phase-2 search that fits under the best solution found so far, so every better
  answer tightens the bound for the rest of the walk. Solving the inverted cube and inverting
  its answer gives a second, structurally different search of the same position; the shorter
  of the two is written out.
- **Deterministic.** The search counts search nodes, never the clock: every instance gets a
  fixed node budget, so two executions write the same bytes and no run depends on how fast the
  machine is.

## Run it locally

```sh
node main.ts                       # reads /input, writes /output
MAKEFUN_INPUT_DIR=in MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22.18 or later runs the TypeScript as it is; nothing to install.

## Licence

MIT, see [LICENSE](LICENSE).
