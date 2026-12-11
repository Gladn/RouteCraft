export const ROUTECRAFT_DATABASE_NAME = "routecraft";
export const ROUTECRAFT_DATABASE_VERSION = 1;

export const routeCraftStores = {
  activeTrip: "activeTrip",
  routeHistory: "routeHistory",
  savedAddresses: "savedAddresses",
  offlineMaps: "offlineMaps",
  syncQueue: "syncQueue",
  appMetadata: "appMetadata",
} as const;

export type RouteCraftStoreName = typeof routeCraftStores[keyof typeof routeCraftStores];

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionCompleted(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export class RouteCraftDatabase {
  private databasePromise: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory?: IDBFactory) {}

  private getFactory(): IDBFactory {
    const factory = this.factory ?? globalThis.indexedDB;
    if (!factory) throw new Error("IndexedDB недоступна в этом браузере.");
    return factory;
  }

  open(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise;
    this.databasePromise = new Promise((resolve, reject) => {
      const request = this.getFactory().open(ROUTECRAFT_DATABASE_NAME, ROUTECRAFT_DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(routeCraftStores.activeTrip)) {
          database.createObjectStore(routeCraftStores.activeTrip, { keyPath: "key" });
        }
        if (!database.objectStoreNames.contains(routeCraftStores.routeHistory)) {
          database.createObjectStore(routeCraftStores.routeHistory, { keyPath: "id" });
        }
        if (!database.objectStoreNames.contains(routeCraftStores.savedAddresses)) {
          const store = database.createObjectStore(routeCraftStores.savedAddresses, { keyPath: "id" });
          store.createIndex("updatedAt", "updatedAt");
        }
        if (!database.objectStoreNames.contains(routeCraftStores.offlineMaps)) {
          database.createObjectStore(routeCraftStores.offlineMaps, { keyPath: "regionId" });
        }
        if (!database.objectStoreNames.contains(routeCraftStores.syncQueue)) {
          database.createObjectStore(routeCraftStores.syncQueue, { keyPath: "id" });
        }
        if (!database.objectStoreNames.contains(routeCraftStores.appMetadata)) {
          database.createObjectStore(routeCraftStores.appMetadata, { keyPath: "key" });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          this.databasePromise = null;
        };
        resolve(database);
      };
      request.onerror = () => {
        this.databasePromise = null;
        reject(request.error ?? new Error("Не удалось открыть IndexedDB."));
      };
      request.onblocked = () => {
        this.databasePromise = null;
        reject(new Error("Обновление локального хранилища заблокировано другой вкладкой."));
      };
    });
    return this.databasePromise;
  }

  async update<T>(
    storeName: RouteCraftStoreName,
    key: IDBValidKey,
    updater: (current: T | undefined) => T,
  ): Promise<void> {
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite", { durability: "strict" });
      const store = transaction.objectStore(storeName);
      const request = store.get(key) as IDBRequest<T | undefined>;
      let settled = false;
      request.onsuccess = () => {
        try {
          store.put(updater(request.result));
        } catch (error) {
          settled = true;
          try { transaction.abort(); } catch { /* Transaction may already be closing. */ }
          reject(error);
        }
      };
      request.onerror = () => {
        settled = true;
        reject(request.error ?? new Error("IndexedDB request failed"));
      };
      transaction.oncomplete = () => { if (!settled) resolve(); };
      transaction.onerror = () => { if (!settled) reject(transaction.error ?? new Error("IndexedDB transaction failed")); };
      transaction.onabort = () => { if (!settled) reject(transaction.error ?? new Error("IndexedDB transaction aborted")); };
    });
  }

  async get<T>(storeName: RouteCraftStoreName, key: IDBValidKey): Promise<T | undefined> {
    const database = await this.open();
    const transaction = database.transaction(storeName, "readonly");
    return requestResult(transaction.objectStore(storeName).get(key)) as Promise<T | undefined>;
  }

  async getAll<T>(storeName: RouteCraftStoreName): Promise<T[]> {
    const database = await this.open();
    const transaction = database.transaction(storeName, "readonly");
    return requestResult(transaction.objectStore(storeName).getAll()) as Promise<T[]>;
  }

  async put<T>(storeName: RouteCraftStoreName, value: T): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(storeName, "readwrite", { durability: "strict" });
    const completed = transactionCompleted(transaction);
    await requestResult(transaction.objectStore(storeName).put(value));
    await completed;
  }

  async delete(storeName: RouteCraftStoreName, key: IDBValidKey): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(storeName, "readwrite");
    const completed = transactionCompleted(transaction);
    await requestResult(transaction.objectStore(storeName).delete(key));
    await completed;
  }

  async clear(storeName: RouteCraftStoreName): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(storeName, "readwrite");
    const completed = transactionCompleted(transaction);
    await requestResult(transaction.objectStore(storeName).clear());
    await completed;
  }
}

export const routeCraftDatabase = new RouteCraftDatabase();
