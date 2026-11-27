import assert from "node:assert/strict";
import test from "node:test";
import { normalizeNumberInputValue } from "../lib/utils";

test("las cantidades eliminan ceros iniciales y conservan decimales y negativos", () => {
  for (const [input, expected] of [
    ["01", "1"],
    ["0015", "15"],
    ["00", "0"],
    ["0", "0"],
    ["0.25", "0.25"],
    ["00.25", "0.25"],
    ["-01", "-1"],
    ["-0.25", "-0.25"],
    ["10", "10"],
    ["", ""],
    ["-", "-"],
    ["0.", "0."],
    ["1e2", "1e2"],
  ]) {
    assert.equal(normalizeNumberInputValue(input), expected);
  }
});
