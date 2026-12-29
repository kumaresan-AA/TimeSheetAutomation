import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  findActiveMaster,
  inferImportMode,
  matchImportFund,
  newestFirst,
} from "../src/masterData.mjs";

test("admin records sort by creation time, then ID, with legacy records last", () => {
  const rows = [
    { id: 8, created_at: null },
    { id: 1, created_at: "2026-03-01T10:00:00" },
    { id: 2, created_at: "2026-03-01T10:00:00" },
    { id: 3, created_at: "2026-03-02T10:00:00" },
    { id: 9, created_at: null },
  ];
  assert.deepEqual(
    newestFirst(rows).map((row) => row.id),
    [3, 2, 1, 9, 8],
  );
  assert.equal(rows[0].id, 8);
});

test("bulk import resolves shared fund IDs and rejects ambiguity", () => {
  const funds = [
    { id: 1, code: "1001", name: "ABC", active: true },
    { id: 2, code: "1001", name: "XYZ", active: true },
    { id: 3, code: "1002", name: "ABC", active: true },
    { id: 4, code: "1003", name: "XYZ", active: false },
  ];
  assert.equal(matchImportFund(funds, " 1001 ", "xyz").fund.id, 2);
  assert.equal(matchImportFund(funds, "1001", "").ambiguous, true);
  assert.equal(matchImportFund(funds, "1001", "missing").ambiguous, true);
  assert.equal(matchImportFund(funds, "", "ABC").ambiguous, true);
  assert.equal(matchImportFund(funds, "", "XYZ").fund.id, 2);
  assert.equal(matchImportFund(funds, "1002", "").fund.id, 3);
});

test("master lookup does not match an empty value to records without a code", () => {
  const groups = [{ id: 1, name: "Allocate to AP Funds", active: true }];
  assert.equal(findActiveMaster(groups, ""), null);
  assert.equal(findActiveMaster(groups, "  "), null);
  assert.equal(findActiveMaster(groups, "Allocate to AP Funds").id, 1);
});

test("bulk import treats an unresolved fund reference as a fund", () => {
  assert.equal(
    inferImportMode({
      explicitMode: "",
      fund: null,
      ambiguousFund: false,
      group: null,
      hasFundReference: true,
    }),
    "FUND",
  );
});

test("bulk import infers allocation groups only when a group matches", () => {
  assert.equal(
    inferImportMode({
      explicitMode: "",
      fund: null,
      ambiguousFund: false,
      group: { id: 1 },
      hasFundReference: true,
    }),
    "ALLOCATION_GROUP",
  );
  assert.equal(
    inferImportMode({
      explicitMode: "",
      fund: null,
      ambiguousFund: false,
      group: null,
      hasFundReference: false,
    }),
    "",
  );
});
