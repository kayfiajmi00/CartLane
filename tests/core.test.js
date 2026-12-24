const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../js/core.js");

const dummy = (overrides = {}) => core.normalizeDummyProduct({
    id: 1, title: "Phone", category: "smartphones", brand: "Acme", price: 100,
    discountPercentage: 10, rating: 4, stock: 5, tags: ["mobile"],
    thumbnail: "https://img.test/t.webp", images: ["https://img.test/1.webp"], ...overrides
});

test("a product price is discounted and rounded to cents", () => {
    assert.equal(dummy({ price: 9.99, discountPercentage: 10.48 }).price, 8.94);
});

test("invalid products and unsafe image URLs are dropped", () => {
    assert.equal(dummy({ price: "free" }), null);
    assert.equal(dummy({ title: "" }), null);
    const product = dummy({ thumbnail: "javascript:alert(1)", images: ["https://img.test/1.webp"] });
    assert.deepEqual(product.images, ["https://img.test/1.webp"]);
    assert.equal(product.thumbnail, "https://img.test/1.webp");
});

test("Fake Store IDs cannot collide with DummyJSON IDs", () => {
    const product = core.normalizeFakeStoreProduct({ id: 1, title: "Shirt", category: "men's clothing", price: 20 });
    assert.equal(product.id, 10001);
    assert.equal(core.groupOf(product), "mens");
    assert.equal(core.maxQuantity(product), core.MAX_PER_ITEM);
});

test("every category belongs to one group only", () => {
    const all = Object.values(core.GROUPS).flatMap(group => group.categories);
    assert.equal(new Set(all).size, all.length);
});

test("totals charge shipping below $100 and waive it from $100", () => {
    const below = core.calculateTotals([{ price: 99.99, quantity: 1 }]);
    assert.equal(below.shipping, 10);
    assert.equal(below.untilFreeShipping, 0.01);
    assert.equal(core.calculateTotals([{ price: 50, quantity: 2 }]).shipping, 0);
    assert.equal(core.calculateTotals([{ price: 50, quantity: 2 }], { express: true }).shipping, 5);
});

test("the first-order discount is applied before tax", () => {
    assert.deepEqual(core.calculateTotals([{ price: 200, quantity: 1 }], { firstOrder: true }), {
        subtotal: 200, discount: 30, tax: 13.6, shipping: 0, total: 183.6, untilFreeShipping: 0
    });
});

test("an empty bag costs nothing, even with express delivery", () => {
    assert.equal(core.calculateTotals([], { express: true }).total, 0);
});

test("products can be filtered by category, words, price, sale, stock and saved", () => {
    const products = [
        dummy(),
        dummy({ id: 2, title: "Rice", brand: "", category: "groceries", tags: [], price: 5, discountPercentage: 0 }),
        dummy({ id: 3, title: "Laptop", category: "laptops", price: 900, stock: 0 })
    ];
    const ids = (filters, saved) => core.selectProducts(products, filters, saved).map(product => product.id);

    assert.deepEqual(ids({ category: "electronics" }), [1, 3]);
    assert.deepEqual(ids({ q: "acme  PHONE" }), [1]);
    assert.deepEqual(ids({ price: "under-25" }), [2]);
    assert.deepEqual(ids({ sale: true, stock: true }), [1]);
    assert.deepEqual(ids({ saved: true }, [2]), [2]);
    assert.deepEqual(ids({ sort: "high" }), [3, 1, 2]);
    assert.deepEqual(products.map(product => product.id), [1, 2, 3], "input order is not changed");
});

test("a stored bag is updated to live prices and stock", () => {
    const { items, changes } = core.reconcileCart([
        { id: 1, title: "Phone", price: 1, quantity: 9, image: "" },
        { id: 3, title: "Laptop", price: 900, quantity: 1, image: "" },
        { id: 99, title: "Other store", price: 7, quantity: 1, image: "" }
    ], [dummy(), dummy({ id: 3, title: "Laptop", stock: 0 })]);

    assert.deepEqual(items.map(item => [item.id, item.price, item.quantity]), [[1, 90, 5], [99, 7, 1]]);
    assert.equal(changes.length, 3);
});

test("shop links survive a round trip through the router", () => {
    const filters = {
        category: "home", q: "salt & pepper", price: "under-25", sort: "low", sale: true, stock: false, saved: false
    };
    assert.deepEqual(core.parseRoute(core.shopHref(filters)), { view: "shop", filters });
});

test("unknown routes and filter values fall back safely", () => {
    assert.equal(core.parseRoute("#/shop?category=constructor&sort=x").filters.category, "");
    assert.equal(core.parseRoute("#/shop?category=constructor&sort=x").filters.sort, "featured");
    assert.deepEqual(core.parseRoute("#/product/12"), { view: "product", id: 12 });
    assert.deepEqual(core.parseRoute("#offers"), { view: "home", anchor: "offers" });
    assert.deepEqual(core.parseRoute("#/nope"), { view: "home", anchor: "" });
});

test("markup in product text is escaped", () => {
    assert.equal(core.escapeHTML(`<img src="x" onerror='a'>&`), "&lt;img src=&quot;x&quot; onerror=&#39;a&#39;&gt;&amp;");
});
