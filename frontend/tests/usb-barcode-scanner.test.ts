import assert from "node:assert/strict";
import test from "node:test";
import { listenForUsbBarcodeScanner } from "../lib/hooks/use-usb-barcode-scanner";

class Field {
  constructor(
    readonly editable: boolean,
    readonly scanner = false,
    readonly contentEditable = false,
  ) {}
  get isContentEditable() {
    return this.contentEditable;
  }
  matches() {
    return this.scanner;
  }
  closest() {
    return this.editable && !this.scanner ? this : null;
  }
}

test("el lector respeta escritura rápida, espacios, Tab y Enter en campos de edición", (t) => {
  const windowTarget = new EventTarget();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalElement = Object.getOwnPropertyDescriptor(
    globalThis,
    "HTMLElement",
  );
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: Object.assign(windowTarget, { setTimeout, clearTimeout }),
  });
  Object.defineProperty(globalThis, "HTMLElement", {
    configurable: true,
    value: Field,
  });
  const scans: string[] = [];
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const stop = listenForUsbBarcodeScanner({
    onScan: (code) => scans.push(code),
  });
  t.after(() => {
    stop();
    if (originalWindow)
      Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (originalElement)
      Object.defineProperty(globalThis, "HTMLElement", originalElement);
    else Reflect.deleteProperty(globalThis, "HTMLElement");
  });

  const press = (
    key: string,
    field: Field,
    options: Record<string, boolean> = {},
  ) => {
    now += 10;
    const event = new Event("keydown", { cancelable: true });
    Object.defineProperties(event, {
      key: { value: key },
      composedPath: { value: () => [field, windowTarget] },
      ...Object.fromEntries(
        Object.entries(options).map(([name, value]) => [name, { value }]),
      ),
    });
    windowTarget.dispatchEvent(event);
    return event.defaultPrevented;
  };
  for (const field of [new Field(true), new Field(false, false, true)]) {
    for (const key of [..."Producto con espacios 123456", "Tab", "Enter"]) {
      assert.equal(press(key, field), false);
    }
  }
  assert.deepEqual(scans, []);

  const reader = new Field(true, true);
  for (const key of "0001234567890") assert.equal(press(key, reader), false);
  assert.equal(press("Enter", reader), true);
  assert.deepEqual(scans, ["0001234567890"]);
  for (const key of "7791234567890") press(key, reader);
  assert.equal(press("Tab", reader), true);
  assert.deepEqual(scans, ["0001234567890", "7791234567890"]);

  const body = new Field(false);
  for (const key of "1234") press(key, body);
  windowTarget.dispatchEvent(new Event("focusin"));
  assert.equal(press("Tab", body), false);

  for (const key of "5678") press(key, body);
  assert.equal(press("Tab", body, { shiftKey: true }), false);
  assert.equal(scans.length, 2);

  for (const key of "9876") press(key, body);
  now += 1000;
  assert.equal(press("Enter", body), false);
  assert.equal(scans.length, 2);

  for (const key of "1234") press(key, body);
  press("Escape", body);
  assert.equal(press("Enter", body), false);

  stop();
  for (const key of "123456") press(key, body);
  assert.equal(press("Enter", body), false);
  assert.equal(scans.length, 2);
});
