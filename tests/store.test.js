const test = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const createStore = require("../js/store.js");

function memoryStorage(initial = {}) {
    const data = new Map(Object.entries(initial).map(([key, value]) => [key, JSON.stringify(value)]));
    return {
        full: false,
        getItem: key => data.get(key) ?? null,
        setItem(key, value) {
            if (this.full) throw new Error("QuotaExceededError");
            data.set(key, value);
        },
        removeItem: key => data.delete(key)
    };
}

const setup = initial => {
    const storage = memoryStorage(initial);
    return { storage, store: createStore({ storage, crypto: webcrypto, iterations: 1000 }) };
};
const product = { id: 1, title: "Mug", price: 10, thumbnail: "", stock: 3 };
const account = { name: "Ada Lane", email: "Ada@Example.com ", password: "secret-1", phone: "123" };
const details = { customer: "Ada Lane", phone: "123", address: "1 Main St", express: false };

test("the bag never holds more than the stock", () => {
    const { store } = setup();
    assert.equal(store.addToCart(product, 2), 2);
    assert.equal(store.addToCart(product, 2), 1);
    assert.equal(store.addToCart(product), 0);
    assert.equal(store.cartCount, 3);
    assert.equal(store.addToCart({ ...product, id: 2, stock: 0 }), 0);
});

test("setting a quantity to zero removes the item", () => {
    const { store } = setup();
    store.addToCart(product);
    store.setQuantity(1, 0);
    assert.deepEqual(store.cart, []);
});

test("bags from earlier versions load and corrupt entries are skipped", () => {
    const { store } = setup({
        "cartlane-cart": [
            { productId: 4, name: "Lamp", discountedPrice: 12.345, thumbnail: "x" },
            null, { id: "bad" }, { id: 5, title: "Cup", price: 1, quantity: 0 }
        ]
    });
    assert.deepEqual(store.cart, [{ id: 4, title: "Lamp", price: 12.35, image: "x", quantity: 1 }]);
});

test("unreadable storage does not break the store", () => {
    const blocked = { getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } };
    const store = createStore({ storage: blocked, crypto: webcrypto, iterations: 1000 });
    assert.equal(store.addToCart(product), 1);
    assert.equal(store.currentUser(), null);
    store.signOut();
});

test("passwords are stored as salted hashes", async () => {
    const { store, storage } = setup();
    await store.register(account);
    assert.equal(storage.getItem("cartlane-users").includes("secret-1"), false);
    assert.equal(storage.getItem("cartlane-current-user").includes("credentials"), false);

    store.signOut();
    await assert.rejects(store.signIn("ada@example.com", "wrong"), /incorrect/);
    assert.equal((await store.signIn("ADA@example.com", "secret-1")).name, "Ada Lane");
    await assert.rejects(store.register(account), /already exists/);
});

test("plain-text passwords from earlier versions are replaced", async () => {
    const { store, storage } = setup({
        "cartlane-users": [{ name: "Old", email: "old@example.com", password: "legacy-pass", phone: "" }]
    });
    assert.equal(await store.upgradePasswords(), 1);
    assert.equal(storage.getItem("cartlane-users").includes("legacy-pass"), false);
    assert.equal((await store.signIn("old@example.com", "legacy-pass")).email, "old@example.com");
    assert.equal(await store.upgradePasswords(), 0);
});

test("the first-order discount is used once per account", async () => {
    const { store } = setup();
    store.addToCart({ ...product, price: 100 });
    assert.equal(store.totals().discount, 0, "guests do not get it");

    await store.register(account);
    assert.equal(store.totals().discount, 15);

    const order = store.placeOrder(details);
    assert.equal(order.discount, 15);
    assert.equal(order.total, 91.8);
    assert.deepEqual(store.cart, []);

    store.addToCart({ ...product, price: 100 });
    assert.equal(store.totals().discount, 0);
    assert.equal(store.ordersFor("ada@example.com").length, 1);
    assert.equal(store.ordersFor("other@example.com").length, 0);
});

test("the bag is kept when an order cannot be saved", async () => {
    const { store, storage } = setup();
    store.addToCart(product);
    assert.throws(() => store.placeOrder(details), /Sign in/);
    await store.register(account);
    assert.throws(() => store.placeOrder({ ...details, address: "  " }), /delivery address/);
    storage.full = true;
    assert.throws(() => store.placeOrder(details), /could not be saved/);
    assert.equal(store.cartCount, 1);
});

test("saving an item twice removes it", () => {
    const { store } = setup();
    assert.equal(store.toggleSaved(7), true);
    assert.equal(store.toggleSaved(7), false);
    assert.deepEqual(store.saved, []);
});
