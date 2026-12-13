import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PRIORITIES, fitProvisions, normalizeFinancialLimits, overLimitProvisions,
  parsePaise, provisionMaximum, redistributePriority, rupeesFromPaise, setProvision,
  sliderBudget, type PriorityWeights,
} from './v2-planning.ts';

function exactHundred(weights: PriorityWeights) {
  assert.equal(Object.values(weights).reduce((sum, value) => sum + value, 0), 100);
  for (const value of Object.values(weights)) assert.ok(Number.isInteger(value) && value >= 0 && value <= 100);
}

test('moving a priority redistributes other integer percentages proportionally', () => {
  const updated = redistributePriority(DEFAULT_PRIORITIES, 'cost', 50);
  assert.deepEqual(updated, { cost: 50, quality: 25, schedule: 17, risk: 8 });
  exactHundred(updated);
});

test('zero weights and rounding retain a valid total through repeated moves', () => {
  let weights = redistributePriority(DEFAULT_PRIORITIES, 'cost', 100);
  assert.deepEqual(weights, { cost: 100, quality: 0, schedule: 0, risk: 0 });
  weights = redistributePriority(weights, 'cost', 0);
  assert.deepEqual(weights, { cost: 0, quality: 50, schedule: 33, risk: 17 });
  for (const [key, value] of [['quality', 71], ['risk', 0], ['schedule', 39], ['cost', 100], ['cost', 42]] as const) {
    weights = redistributePriority(weights, key, value);
    exactHundred(weights);
  }
});

test('provisions cannot exceed the budget and remain proportional if it falls', () => {
  const budget = sliderBudget('10000.01');
  assert.equal(budget, 1000000);
  assert.equal(sliderBudget('10000.00'), 999999);
  assert.equal(sliderBudget('90071992547409.92'), null);
  assert.equal(parsePaise('128.05'), 12805);
  assert.equal(rupeesFromPaise(12805), '128.05');
  const initial = { works: 600000, fee: 200000, contingency: 100000 };
  assert.equal(provisionMaximum(initial, 'fee', budget!), 300000);
  assert.equal(provisionMaximum(initial, 'fee', budget!, { works: 100, fee: 20, contingency: 100 }), 200000);
  assert.deepEqual(setProvision(initial, 'fee', 500000, budget!),
    { works: 600000, fee: 300000, contingency: 100000 });
  const fitted = fitProvisions(initial, 500000);
  assert.deepEqual(fitted, { works: 333333, fee: 111111, contingency: 55556 });
  assert.equal(Object.values(fitted).reduce((a, b) => a + b, 0), 500000);
});

test('server financial caps constrain each slider and flag a draft saved under an older policy', () => {
  const limits = normalizeFinancialLimits({ works: 60, fee: 15, contingency: 10 });
  const budget = 1_000_000;
  assert.deepEqual(limits, { works: 60, fee: 15, contingency: 10 });
  assert.equal(provisionMaximum({ works: 0, fee: 100_000, contingency: 0 }, 'works', budget, limits), 600_000);
  assert.deepEqual(setProvision({ works: 0, fee: 100_000, contingency: 0 }, 'works', 900_000, budget, limits),
    { works: 600_000, fee: 100_000, contingency: 0 });
  assert.deepEqual(overLimitProvisions({ works: 600_001, fee: 150_000, contingency: 100_000 }, budget, limits), ['works']);
  assert.deepEqual(normalizeFinancialLimits({ works: 60, fee: 150, contingency: 10 }),
    { works: 100, fee: 100, contingency: 100 });
});
