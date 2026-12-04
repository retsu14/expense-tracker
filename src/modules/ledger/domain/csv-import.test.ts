import { describe, expect, it } from "vitest";

import {
  detectDelimiter,
  guessMapping,
  mapRows,
  parseAmount,
  parseCsv,
  parseDate,
} from "./csv-import";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, BOM, CRLF and semicolons", () => {
    expect(
      parseCsv(
        '﻿Date,Note,Amount\r\n2026-03-01,"Lunch, Jollibee",-150\r\n2026-03-02,"Say ""hi""",200\n',
      ),
    ).toEqual([
      ["Date", "Note", "Amount"],
      ["2026-03-01", "Lunch, Jollibee", "-150"],
      ["2026-03-02", 'Say "hi"', "200"],
    ]);
    expect(parseCsv("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("parseDate / parseAmount", () => {
  it("reads common date formats", () => {
    expect(parseDate("2026-03-05", "dmy")).toBe("2026-03-05");
    expect(parseDate("03/05/2026", "mdy")).toBe("2026-03-05");
    expect(parseDate("05/03/2026 10:30", "dmy")).toBe("2026-03-05");
    expect(parseDate("5.3.26", "dmy")).toBe("2026-03-05");
    expect(parseDate("31/02/2026", "dmy")).toBeNull();
  });

  it("reads peso amounts and negatives", () => {
    expect(parseAmount("₱1,234.50")).toBe(123450);
    expect(parseAmount("-150")).toBe(-15000);
    expect(parseAmount("(99.90)")).toBe(-9990);
    expect(parseAmount("PHP 20")).toBe(2000);
    expect(parseAmount("abc")).toBeNull();
  });
});

describe("mapRows", () => {
  const rows = [
    ["Date", "Description", "Amount", "Category"],
    ["2026-03-01", "Grab", "-180", "Transport"],
    ["2026-03-01", "Grab", "-180", "Transport"],
    ["2026-03-02", "Salary", "15000", "Salary"],
    ["bad", "x", "1", ""],
  ];
  const mapping = {
    date: 0,
    amount: 2,
    note: 1,
    category: 3,
    dateFormat: "ymd" as const,
    sign: "negative_is_expense" as const,
  };

  it("maps rows, signs and errors with stable distinct keys", () => {
    const { parsed, errors } = mapRows(rows, mapping, true);
    expect(parsed.map((p) => [p.kind, p.amount, p.category])).toEqual([
      ["expense", 18000, "Transport"],
      ["expense", 18000, "Transport"],
      ["income", 1500000, "Salary"],
    ]);
    expect(parsed[0]?.key).not.toBe(parsed[1]?.key);
    expect(mapRows(rows, mapping, true).parsed[0]?.key).toBe(parsed[0]?.key);
    expect(errors).toEqual([{ line: 5, message: 'Can\'t read the date "bad".' }]);
  });

  it("guesses columns from headers", () => {
    expect(guessMapping(["Posted Date", "Particulars", "Amount (PHP)"])).toMatchObject({
      date: 0,
      note: 1,
      amount: 2,
      type: null,
    });
  });

  it("caps category names at 60 characters", () => {
    const long = "x".repeat(80);
    const { parsed } = mapRows(
      [["2026-03-01", "-5", long]],
      { ...mapping, amount: 1, note: null, category: 2 },
      false,
    );
    expect(parsed[0]?.category).toHaveLength(60);
  });
});

describe("re-importing the app's own export", () => {
  const csv = [
    "﻿Date,Type,Amount (PHP),Wallet,To wallet,Category,Note,Tags",
    "2026-03-01 08:15,expense,-150,Cash,,Food,'=SUM(A1),",
    "2026-03-02 09:00,income,15000,Cash,,Salary,Payday,",
    "2026-03-03 10:00,transfer,500,Cash,GCash,,,",
    "2026-03-04 11:00,expense,-20,Cash,,'+Fees,'-note @home,",
  ].join("\r\n");

  it("uses the Type column, skips transfers and strips the formula guard", () => {
    const rows = parseCsv(csv);
    const guess = guessMapping(rows[0] ?? []);
    expect(guess).toMatchObject({ date: 0, type: 1, amount: 2, category: 5, note: 6 });
    const { parsed, errors, transfers } = mapRows(
      rows,
      {
        date: guess.date ?? 0,
        amount: guess.amount ?? 1,
        note: guess.note ?? null,
        category: guess.category ?? null,
        type: guess.type ?? null,
        dateFormat: "ymd",
        // Even with a misleading sign mode, Type decides the kind.
        sign: "all_income",
      },
      true,
    );
    expect(errors).toEqual([]);
    expect(transfers).toBe(1);
    expect(parsed.map((p) => [p.date, p.kind, p.amount, p.category, p.note])).toEqual([
      ["2026-03-01", "expense", 15000, "Food", "=SUM(A1)"],
      ["2026-03-02", "income", 1500000, "Salary", "Payday"],
      ["2026-03-04", "expense", 2000, "+Fees", "-note @home"],
    ]);
  });
});

describe("decimal comma", () => {
  it("reads amounts by delimiter", () => {
    expect(parseAmount("12,50", ";")).toBe(1250);
    expect(parseAmount("1,234.56", ",")).toBe(123456);
    expect(parseAmount("1.234,56", ";")).toBe(123456);
    expect(parseAmount("-1.234,5", ";")).toBe(-123450);
    expect(parseAmount("12,50")).toBe(1250);
    expect(parseAmount("1,234")).toBe(123400);
    expect(parseAmount("1234.56", ";")).toBe(123456);
    expect(parseAmount("1.234", ";")).toBe(123400);
  });

  it("detects the delimiter and threads it through mapRows", () => {
    const text = "Date;Note;Amount\n2026-03-01;Lunch;-12,50\n";
    expect(detectDelimiter(text)).toBe(";");
    const { parsed } = mapRows(
      parseCsv(text),
      {
        date: 0,
        amount: 2,
        note: 1,
        category: null,
        dateFormat: "ymd",
        sign: "negative_is_expense",
        delimiter: ";",
      },
      true,
    );
    expect(parsed[0]).toMatchObject({ kind: "expense", amount: 1250 });
  });
});
