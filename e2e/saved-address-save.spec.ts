import { expect, test } from "@playwright/test";

test("saves a selected address to IndexedDB and closes the dialog", async ({ context, page }) => {
  await context.route("**/api/geocode**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify([{
      id: "test-address",
      displayName: "Сейфуллина проспект 184/1, Алма-Ата, Алматы",
      originalAddress: "Сейфуллина проспект 184/1, Алма-Ата, Алматы",
      lat: 43.25,
      lon: 76.94,
      type: "PointAddress",
    }]),
  }));
  await page.goto("/");

  const start = page.getByRole("combobox", { name: "Стартовая точка" });
  await start.fill("Сейфуллина 184/1");
  await page.getByRole("option", { name: /Сейфуллина проспект 184\/1/ }).click();
  await page.getByRole("button", { name: "Сохранить адрес" }).click();

  const dialog = page.getByRole("dialog", { name: "Сохранённые адреса" });
  await dialog.getByLabel("Название адреса").fill("Тестовый склад");
  await dialog.getByRole("button", { name: "Сохранить", exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(start).toHaveValue("Сейфуллина проспект 184/1, Алма-Ата, Алматы");
  await expect.poll(() => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("savedAddresses", "readonly");
    const addresses = await new Promise<Array<{ name: string; address: string }>>((resolve, reject) => {
      const request = transaction.objectStore("savedAddresses").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return addresses;
  })).toMatchObject([{
    name: "Тестовый склад",
    address: "Сейфуллина проспект 184/1, Алма-Ата, Алматы",
  }]);

  await page.getByRole("button", { name: "Сохранить адрес" }).click();
  const duplicateDialog = page.getByRole("dialog", { name: "Сохранённые адреса" });
  await duplicateDialog.getByLabel("Название адреса").fill("Второй получатель");
  await duplicateDialog.getByRole("button", { name: "Сохранить", exact: true }).click();
  const duplicateConfirmation = page.getByRole("dialog", { name: "Этот адрес уже сохранён" });
  await expect(duplicateConfirmation).toBeVisible();
  await duplicateConfirmation.getByRole("button", { name: "Сохранить отдельно" }).click();
  await expect(duplicateDialog).toHaveCount(0);

  await expect.poll(() => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("savedAddresses", "readonly");
    const names = await new Promise<string[]>((resolve, reject) => {
      const request = transaction.objectStore("savedAddresses").getAll();
      request.onsuccess = () => resolve((request.result as Array<{ name: string }>).map((item) => item.name).sort());
      request.onerror = () => reject(request.error);
    });
    database.close();
    return names;
  })).toEqual(["Второй получатель", "Тестовый склад"]);
});
