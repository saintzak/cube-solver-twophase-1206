# Cube solver

Two-phase Kociemba search over six views of the cube (three rotations, cube and inverse), with a deterministic node budget.

Run: `node main.ts` (reads /input/<id>/cube.txt, writes /output/<id>/solution.txt).
Search is counted in nodes, never in seconds, so two executions write the same bytes.
