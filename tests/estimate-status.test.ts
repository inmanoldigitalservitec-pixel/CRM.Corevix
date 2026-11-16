import assert from "node:assert/strict";
import test from "node:test";
import { ESTIMATE_STATUSES, estimateStatusActions } from "../src/lib/estimates/status.ts";

test("only the six official quote states exist", () => {
  assert.deepEqual(ESTIMATE_STATUSES, [
    "Draft",
    "Sent",
    "Accepted",
    "Declined",
    "Expired",
    "Converted",
  ]);
});

test("manual quote actions follow the commercial lifecycle", () => {
  assert.deepEqual(
    estimateStatusActions("Draft").map((action) => action.status),
    ["Sent"],
  );
  assert.deepEqual(
    estimateStatusActions("Sent").map((action) => action.status),
    ["Accepted", "Declined"],
  );
  for (const status of ["Accepted", "Declined", "Expired", "Converted"]) {
    assert.deepEqual(estimateStatusActions(status), []);
  }
});
