import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const context = vm.createContext({ console, process, setTimeout, clearTimeout, setInterval, clearInterval, AbortController });

async function loadTs(path, imports) {
  const source = await fs.readFile(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = new vm.SourceTextModule(js, { context, identifier: path });
  await module.link((specifier) => {
    const exports = imports[specifier];
    if (!exports) throw new Error(`Unexpected import: ${specifier}`);
    return new vm.SyntheticModule(Object.keys(exports), function () {
      for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
    }, { context });
  });
  await module.evaluate();
  return module.namespace;
}

class ApiError extends Error {
  constructor(status) { super(`HTTP ${status}`); this.status = status; }
}
let detail;
const apiClient = { get: async () => {
  if (detail instanceof Error) throw detail;
  return detail;
} };
const placesApi = await loadTs('../src/entities/place/api/placesApi.ts', {
  'expo-location': {},
  'react-native': { Platform: { OS: 'android' } },
  '@/shared/api/client': { ApiError, apiClient },
});
detail = { locationId: 'place-1', name: 'Place', latitude: 10, longitude: 106 };
assert.equal((await placesApi.fetchPublicPlaceById('place-1')).id, 'place-1');
detail = new ApiError(404);
assert.equal(await placesApi.fetchPublicPlaceById('place-1'), null);
detail = new ApiError(503);
await assert.rejects(placesApi.fetchPublicPlaceById('place-1'), (error) => error === detail);
detail = {};
await assert.rejects(placesApi.fetchPublicPlaceById('place-1'), /Invalid location detail/);

const events = [];
let stateListener;
const appState = {
  currentState: 'active',
  addEventListener: (_name, listener) => {
    stateListener = listener;
    return { remove() {} };
  },
};
const sockets = [];
class Socket {
  static OPEN = 1;
  readyState = 1;
  constructor() { sockets.push(this); }
  send() {}
  close() {}
}
context.WebSocket = Socket;
const socketModule = await loadTs('../src/features/notifications/model/liveSocketService.ts', {
  'react-native': { AppState: appState },
  '@/shared/api/client': {
    getStoredBackendAccessToken: async () => null,
    refreshBackendAccessToken: async () => null,
    resolveServiceUrl: () => 'http://localhost:5267',
  },
  './pushNotificationService': {
    emitLiveSync: (event) => events.push(event),
    syncNotificationsFromBackend: async () => {},
  },
});
const stopSocket = socketModule.startLiveSocket();
const firstSocket = sockets[0];
firstSocket.onopen();
assert.equal(events.length, 0);
firstSocket.onmessage({ data: JSON.stringify({ type: 'connected' }) });
firstSocket.onmessage({ data: JSON.stringify({ type: 'location_updated', locationId: 'place-1', reason: 'LifecycleUpdated' }) });
assert.equal(events[0].eventType, 'SocketConnected');
assert.equal(events[1].sourceId, 'place-1');
assert.equal(events[1].eventType, 'LifecycleUpdated');
stateListener('background');
stateListener('active');
assert.equal(sockets.length, 2);
sockets[1].onmessage({ data: JSON.stringify({ type: 'connected' }) });
assert.equal(events[2].eventType, 'SocketConnected');
stopSocket();

const values = [];
let index = 0;
let effects = [];
function sameDeps(a, b) { return a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i])); }
const react = {
  useRef(initial) {
    const i = index++;
    return values[i] ?? (values[i] = { current: initial });
  },
  useState(initial) {
    const i = index++;
    if (!(i in values)) values[i] = typeof initial === 'function' ? initial() : initial;
    return [values[i], (value) => { values[i] = typeof value === 'function' ? value(values[i]) : value; }];
  },
  useMemo(factory, deps) {
    const i = index++;
    if (!values[i] || !sameDeps(values[i].deps, deps)) values[i] = { deps, value: factory() };
    return values[i].value;
  },
  useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
  useEffect(effect, deps) {
    const i = index++;
    if (!values[i] || !sameDeps(values[i].deps, deps)) {
      const previous = values[i];
      effects.push(() => {
        previous?.cleanup?.();
        values[i] = { deps, cleanup: effect() };
      });
    }
  },
};
const disk = new Map();
const storage = {
  getItem: async (key) => disk.get(key) ?? null,
  setItem: async (key, value) => { disk.set(key, value); },
  getAllKeys: async () => [...disk.keys()],
  multiRemove: async (keys) => { for (const key of keys) disk.delete(key); },
};
const responses = [];
const hookModule = await loadTs('../src/features/discovery/model/hooks/useNearbyPlaces.ts', {
  '@react-native-async-storage/async-storage': { default: storage },
  react,
  '@/entities/place': {
    mergePlaceMetadata: placesApi.mergePlaceMetadata,
    fetchPublicPlaceById: async () => null,
    fetchPlacesInBBox: () => {
      const response = responses.shift();
      if (!response) throw new Error('Unexpected region request');
      return response;
    },
  },
});
const box = { north: 11, south: 10, east: 107, west: 106 };
const criteria = {};
function render() {
  index = 0;
  effects = [];
  const result = hookModule.useNearbyPlaces(box, criteria);
  for (const effect of effects) effect();
  return result;
}
async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}
const a = { id: 'a', name: 'A', lat: 10.1, lng: 106.1 };
const b = { id: 'b', name: 'B', lat: 10.2, lng: 106.2 };
responses.push(Promise.resolve([a, b]));
let hook = render();
await settle();
hook = render();
assert.equal(hook.places.length, 2);
assert.equal([...disk.values()].some((value) => JSON.parse(value).some((place) => place.id === 'a')), true);
hook.selectPlace('a');
hook = render();
let finishOld;
responses.push(new Promise((resolve) => { finishOld = resolve; }));
hook.refresh();
hook.removePlace('a');
finishOld([a, b]);
await settle();
hook = render();
assert.deepEqual(Array.from(hook.places, (place) => place.id), ['b']);
assert.equal(hook.selectedId, null);
assert.equal([...disk.values()].some((value) => JSON.parse(value).some((place) => place.id === 'a')), false);
responses.push(Promise.resolve([a]));
hook.refresh(true);
await settle();
hook = render();
assert.deepEqual(Array.from(hook.places, (place) => place.id), ['a']);
responses.push(Promise.reject(new Error('offline')));
hook.refresh(true);
await settle();
hook = render();
assert.deepEqual(Array.from(hook.places, (place) => place.id), ['a']);
assert.ok(hook.error);
console.log('Location visibility, reconnect and cache tests passed.');
