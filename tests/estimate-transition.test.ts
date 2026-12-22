import test from "node:test";
import assert from "node:assert/strict";
import {
  estimatesComplete,
  nextStatusAfterEstimateSave,
  type EstimateState,
} from "../lib/estimate-transition.ts";

const base: EstimateState = {
  status: "Pending estimation",
  estimateDesignDays: null,
  estimateEngineeringDays: null,
  estimateDesignNa: false,
  estimateEngineeringNa: false,
  estimateConfirmed: false,
};

test("estimatesComplete requires every applicable discipline to have a number or be marked n/a", () => {
  assert.equal(estimatesComplete(base), false);
  assert.equal(estimatesComplete({ ...base, estimateDesignDays: 3 }), false);
  assert.equal(
    estimatesComplete({ ...base, estimateDesignDays: 3, estimateEngineeringDays: 5 }),
    true,
  );
  assert.equal(
    estimatesComplete({ ...base, estimateDesignNa: true, estimateEngineeringDays: 5 }),
    true,
  );
  assert.equal(
    estimatesComplete({ ...base, estimateDesignNa: true, estimateEngineeringNa: true }),
    true,
  );
});

test("nextStatusAfterEstimateSave: a partial estimate never triggers the transition", () => {
  assert.equal(
    nextStatusAfterEstimateSave({ ...base, estimateDesignDays: 3, estimateConfirmed: true }),
    null,
  );
});

test("nextStatusAfterEstimateSave: complete but not confirmed never triggers the transition", () => {
  assert.equal(
    nextStatusAfterEstimateSave({
      ...base,
      estimateDesignDays: 3,
      estimateEngineeringDays: 5,
      estimateConfirmed: false,
    }),
    null,
  );
});

test("nextStatusAfterEstimateSave: complete AND confirmed from Pending estimation moves to Pending timeline", () => {
  assert.equal(
    nextStatusAfterEstimateSave({
      ...base,
      estimateDesignDays: 3,
      estimateEngineeringDays: 5,
      estimateConfirmed: true,
    }),
    "Pending timeline",
  );
});

test("nextStatusAfterEstimateSave: never moves a later-stage record backward or forward", () => {
  for (const status of ["Planned", "In progress (tech)", "Delivered", "Pending timeline"]) {
    assert.equal(
      nextStatusAfterEstimateSave({
        ...base,
        status,
        estimateDesignDays: 3,
        estimateEngineeringDays: 5,
        estimateConfirmed: true,
      }),
      null,
      status,
    );
  }
});
