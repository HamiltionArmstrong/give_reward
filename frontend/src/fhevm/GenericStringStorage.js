export class GenericStringInMemoryStorage {
  constructor() {
    this._store = new Map();
  }
  getItem(key) {
    return this._store.has(key) ? this._store.get(key) : null;
  }
  setItem(key, value) {
    this._store.set(key, value);
  }
  removeItem(key) {
    this._store.delete(key);
  }
}


