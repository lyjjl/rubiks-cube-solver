# Rubik's Cube solver

A 3x3x3 cube solver for make.fun's *Build the best Rubik's Cube solver* bounty
(29 November 2026).

`main.ts` reads every instance under `/input/<id>/cube.txt`, solves it, and
writes the move string to `/output/<id>/solution.txt`.

The search is Kociemba's two-phase algorithm as Shuang Chen's
[min2phase](https://github.com/cs0x7f/min2phase.js) implements it (vendored in
`solver.js`, GPL-3.0): symmetry-compressed move and pruning tables are built at
startup, phase-1 endpoints are probed against phase 2, and every instance is
given a fixed, deterministic probe budget -- the search counts probes, never
the clock, so two runs answer byte for byte the same.

Each candidate is replayed on an independent cubie model and simplified
(same-face turns merged, opposite faces commuted) before it is written.

## Run

```sh
node main.ts                       # reads /input, writes /output
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Licence

GPL-3.0. `solver.js` is Chen Shuang's min2phase, GPL-3.0; see `LICENSE`.
