import assert from "node:assert/strict";
import test from "node:test";
import { getInvoiceState } from "../src/lib/invoices/invoice-state.ts";

const today = "2026-11-12";

test("a draft has no collection state, even with a past due date", () => {
  const state = getInvoiceState({ status: "Draft", due_date: "2026-11-01" }, null, today);
  assert.equal(state.documentStatus, "Draft");
  assert.equal(state.collectionStatus, null);
  assert.equal(state.isOverdue, false);
});

test("an issued invoice with a balance becomes overdue after its due date", () => {
  const state = getInvoiceState(
    { status: "Sent", due_date: "2026-11-11" },
    { outstandingBalance: 4000, completedAmount: 0 },
    today,
  );
  assert.equal(state.documentStatus, "Sent");
  assert.equal(state.collectionStatus, "Overdue");
});

test("an overdue invoice preserves partial payment information", () => {
  const state = getInvoiceState(
    { status: "Sent", due_date: "2026-11-11" },
    { outstandingBalance: 4000, completedAmount: 46000 },
    today,
  );
  assert.equal(state.collectionStatus, "Overdue");
  assert.equal(state.hasPartialPayment, true);
});

test("a partially paid invoice before the due date remains partial", () => {
  const state = getInvoiceState(
    { status: "Sent", due_date: "2026-11-19" },
    { outstandingBalance: 4000, completedAmount: 46000 },
    today,
  );
  assert.equal(state.collectionStatus, "Partially Paid");
});

test("a fully paid invoice does not become overdue", () => {
  const state = getInvoiceState(
    { status: "Paid", due_date: "2026-11-01" },
    { outstandingBalance: 0, completedAmount: 50000 },
    today,
  );
  assert.equal(state.documentStatus, "Sent");
  assert.equal(state.collectionStatus, "Paid");
  assert.equal(state.isOverdue, false);
});

test("a refund can reopen a paid invoice", () => {
  const state = getInvoiceState(
    { status: "Paid", due_date: "2026-11-01" },
    { outstandingBalance: 10000, completedAmount: 40000 },
    today,
  );
  assert.equal(state.documentStatus, "Sent");
  assert.equal(state.collectionStatus, "Overdue");
});

test("a credit without a payment reduces the balance without claiming a partial payment", () => {
  const state = getInvoiceState(
    { status: "Sent", due_date: "2026-11-19", total: 50000 },
    { outstandingBalance: 40000, completedAmount: 0, validCredits: 10000 },
    today,
  );
  assert.equal(state.collectionStatus, "Pending");
  assert.equal(state.hasPartialPayment, false);
});

test("a zero total issued invoice does not become paid solely from a zero balance", () => {
  const state = getInvoiceState({ status: "Sent", total: 0 }, { outstandingBalance: 0 }, today);
  assert.equal(state.collectionStatus, "Pending");
});
