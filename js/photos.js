/* Receipt photos and automatic daily copies of the data, in this browser's IndexedDB.
 * (The data itself is in localStorage: see store.js.) */
(function () {
  'use strict';
  const DAY = 86400000;
  const KEEP = 14; // daily copies
  let opening;

  function open() {
    opening ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('money-manager-photos', 2);
      request.onupgradeneeded = () => {
        const names = request.result.objectStoreNames;
        if (!names.contains('photos')) request.result.createObjectStore('photos', { keyPath: 'id' });
        if (!names.contains('copies')) request.result.createObjectStore('copies', { keyPath: 'day' });
      };
      request.onsuccess = () => {
        // Step aside if another tab has a newer version of the app.
        request.result.onversionchange = () => { request.result.close(); opening = null; };
        resolve(request.result);
      };
      request.onerror = () => { opening = null; reject(request.error); };
    });
    return opening;
  }

  async function run(mode, action, name = 'photos') {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const request = action(tx.objectStore(name));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  const isPhoto = (data) => typeof data === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data);

  /** Shrinks a picture to a readable receipt size, as a JPEG data URL. */
  async function shrink(file) {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.75);
  }

  const put = (id, data) => run('readwrite', (store) => store.put({ id, data, added: Date.now() }));

  window.Copies = {
    /** Keeps the latest data of each day, for the last 14 days the app was used. */
    async save(day, state) {
      await run('readwrite', (store) => store.put({ day, saved: Date.now(), state: JSON.parse(JSON.stringify(state)) }), 'copies');
      const days = await run('readonly', (store) => store.getAllKeys(), 'copies');
      const old = days.sort().slice(0, -KEEP);
      if (old.length) await run('readwrite', (store) => { old.forEach((d) => store.delete(d)); }, 'copies');
    },
    /** Newest first. Copies that can't be read are left out. */
    async list() {
      const all = await run('readonly', (store) => store.getAll(), 'copies');
      return all.sort((a, b) => b.day.localeCompare(a.day)).flatMap((c) => {
        try { return [{ ...c, state: Core.validateState(c.state) }]; } catch { return []; }
      });
    },
    clear: () => run('readwrite', (store) => store.clear(), 'copies'),
  };

  window.Photos = {
    isPhoto,
    put,
    async add(file) {
      const id = Core.newId();
      const data = await shrink(file);
      await put(id, data);
      return { id, data };
    },
    get: async (id) => (await run('readonly', (store) => store.get(id)))?.data,
    clear: () => run('readwrite', (store) => store.clear()),
    /** Removes photos no entry uses. Recent ones stay, so undo still works. */
    async tidy(usedIds) {
      const used = new Set(usedIds);
      const all = await run('readonly', (store) => store.getAll());
      const old = all.filter((p) => !used.has(p.id) && Date.now() - p.added > DAY);
      if (old.length) await run('readwrite', (store) => { old.forEach((p) => store.delete(p.id)); });
    },
  };
})();
