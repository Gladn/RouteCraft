import { describe, expect, it } from "vitest";
import { mapImportedTable, validateImportCapacity } from "./map-import";
import { inferColumnMapping, validateColumnMapping } from "./normalize-columns";
import { parseCsv } from "./parse-csv";
import { parseMultilineAddresses } from "./parse-text";
import { selectXlsxTable } from "./parse-xlsx";

describe("route import", () => {
  it("parses multiline paste and ignores empty LF/CRLF lines", () => {
    const rows = parseMultilineAddresses(" Алматы, Абая 25\r\n\r\nАлматы, Толе би 101\n  \n");
    expect(rows.map((row) => row.address)).toEqual(["Алматы, Абая 25", "Алматы, Толе би 101"]);
  });

  it("preserves duplicate addresses as separate business stops", () => {
    const rows = parseMultilineAddresses("Абая 25\nАбая 25");
    expect(rows).toHaveLength(2);
    expect(rows[0].id).not.toBe(rows[1].id);
  });

  it("parses quoted CSV values", () => {
    const table = parseCsv('address,name,phone,comment\r\n"Алматы, Абая 25","Иванов","+77001","Позвонить, заранее"');
    expect(table.rows[0]).toEqual(["Алматы, Абая 25", "Иванов", "+77001", "Позвонить, заранее"]);
  });

  it("detects semicolon-separated Russian Excel CSV and keeps commas in addresses", () => {
    const table = parseCsv('Адрес;Клиент;Телефон;Комментарий\n"Алматы, Абая 25";"Иванов";"+77001234567";"Позвонить заранее"');
    expect(table.headers).toEqual(["Адрес", "Клиент", "Телефон", "Комментарий"]);
    expect(table.rows[0]).toEqual(["Алматы, Абая 25", "Иванов", "+77001234567", "Позвонить заранее"]);
  });

  it("detects TSV without treating an address comma as a delimiter", () => {
    const table = parseCsv("Адрес\tКлиент\tТелефон\tКомментарий\nАлматы, Абая 25\tИванов\t+77001234567\tПозвонить заранее", "orders.tsv");
    expect(table.rows[0]).toEqual(["Алматы, Абая 25", "Иванов", "+77001234567", "Позвонить заранее"]);
  });

  it("keeps a quoted semicolon inside a semicolon-separated comment", () => {
    const table = parseCsv('address;comment\n"Алматы, Абая 25";"Вход со двора; позвонить"');
    expect(table.rows[0]).toEqual(["Алматы, Абая 25", "Вход со двора; позвонить"]);
  });

  it("handles UTF-8 BOM in semicolon-separated CSV", () => {
    const table = parseCsv('\uFEFFАдрес;Клиент;Телефон\n"Алматы, Абая 25";"Иванов";"+07001"\n');
    expect(table.headers[0]).toBe("Адрес");
    expect(table.rows).toEqual([["Алматы, Абая 25", "Иванов", "+07001"]]);
  });

  it("handles CRLF in semicolon-separated CSV", () => {
    const table = parseCsv('Адрес;Клиент\r\n"Алматы, Абая 25";"Иванов"\r\n');
    expect(table.rows).toEqual([["Алматы, Абая 25", "Иванов"]]);
  });

  it("retains a phone from semicolon CSV as a string", () => {
    const table = parseCsv("адрес;телефон\nАбая 25;+007001");
    const [row] = mapImportedTable(table, inferColumnMapping(table.headers));
    expect(row.metadata.phone).toBe("+007001");
    expect(typeof row.metadata.phone).toBe("string");
  });

  it("rejects invalid CSV with an unclosed quote", () => {
    expect(() => parseCsv('address,name\n"Абая 25,Иванов')).toThrow("незакрытое");
  });

  it("recognizes Russian aliases and retains phone as a string", () => {
    const table = parseCsv('адрес,клиент,телефон,комментарий\n"Абая 25","Иванов","+07001","Вход"');
    const mapping = inferColumnMapping(table.headers);
    const [row] = mapImportedTable(table, mapping);
    expect(mapping).toMatchObject({ 0: "address", 1: "name", 2: "phone", 3: "comment" });
    expect(row.metadata.phone).toBe("+07001");
  });

  it("requires one address column and supports custom mapping", () => {
    expect(validateColumnMapping({ 0: "name", 1: "phone" })).toContain("В файле не выбрана колонка с адресом.");
    const table = parseCsv("Место,Заказчик\nАбая 25,Иванов");
    const [row] = mapImportedTable(table, { 0: "address", 1: "name" });
    expect(row).toMatchObject({ address: "Абая 25", metadata: { name: "Иванов" } });
  });

  it("selects the first suitable XLSX sheet", () => {
    const table = selectXlsxTable([
      { sheet: "Пустой", data: [["Справка"], ["нет данных"]] },
      { sheet: "Доставка", data: [["Адрес", "Клиент", "Телефон"], ["Абая 25", "Иванов", "+07001"]] },
    ], "orders.xlsx");
    expect(table.sheetName).toBe("Доставка");
    expect(mapImportedTable(table, inferColumnMapping(table.headers))[0].metadata.phone).toBe("+07001");
  });

  it("parses a real XLSX workbook without a custom XLSX parser", async () => {
    const writeXlsxFile = (await import("write-excel-file/node")).default;
    const readXlsxFile = (await import("read-excel-file/node")).default;
    const buffer = await writeXlsxFile([
      ["Адрес", "Клиент", "Телефон"],
      ["Абая 25", "Иванов", "+07001"],
    ]).toBuffer();
    const sheets = await readXlsxFile(buffer);
    const table = selectXlsxTable(sheets as unknown as Array<{ sheet: string; data: unknown[][] }>, "orders.xlsx");
    const [row] = mapImportedTable(table, inferColumnMapping(table.headers));
    expect(row).toMatchObject({ address: "Абая 25", metadata: { name: "Иванов", phone: "+07001" } });
  });

  it("reports route capacity instead of silently dropping rows", () => {
    expect(validateImportCapacity(18, 4, 20)).toContain("только 16");
    expect(validateImportCapacity(16, 4, 20)).toBeNull();
  });
});
