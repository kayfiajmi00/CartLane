/*
 * Catalogue and pricing rules. No DOM and no storage access, so the same file
 * runs in the browser (window.CartLane.core) and in the Node tests.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.CartLane = Object.assign(root.CartLane || {}, { core: factory() });
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const TAX_RATE = 0.08;
    const FREE_SHIPPING_FROM = 100;
    const STANDARD_SHIPPING = 10;
    const EXPRESS_SURCHARGE = 5;
    const FIRST_ORDER_DISCOUNT = 0.15;
    const MAX_PER_ITEM = 20;
    const SALE_THRESHOLD = 10;

    const GROUPS = {
        electronics: {
            title: "Electronics",
            categories: ["smartphones", "laptops", "mobile-accessories", "tablets", "electronics"]
        },
        jewelry: {
            title: "Jewelry & Watches",
            categories: ["womens-jewellery", "mens-watches", "womens-watches", "jewelery"]
        },
        mens: {
            title: "Men's Style",
            categories: ["mens-shirts", "mens-shoes", "men's clothing"]
        },
        womens: {
            title: "Women's Style",
            categories: ["tops", "womens-dresses", "womens-shoes", "women's clothing"]
        },
        accessories: {
            title: "Bags & Accessories",
            categories: ["womens-bags", "mens-bags", "sunglasses", "accessories"]
        },
        beauty: {
            title: "Beauty & Fragrance",
            categories: ["beauty", "fragrances", "skin-care"]
        },
        home: {
            title: "Home & Kitchen",
            categories: ["furniture", "home-decoration", "kitchen-accessories"]
        },
        groceries: {
            title: "Groceries",
            categories: ["groceries"]
        },
        sports: {
            title: "Sports",
            categories: ["sports-accessories"]
        },
        motors: {
            title: "Cars & Motorcycles",
            categories: ["vehicle", "motorcycle"]
        }
    };

    const PRICE_BANDS = {
        "under-25": { label: "Under $25", min: 0, max: 25 },
        "25-100": { label: "$25 to $100", min: 25, max: 100 },
        "100-500": { label: "$100 to $500", min: 100, max: 500 },
        "over-500": { label: "$500 and over", min: 500, max: Infinity }
    };

    const SORTS = {
        featured: "Featured",
        low: "Price: low to high",
        high: "Price: high to low",
        rating: "Highest rated",
        discount: "Biggest discount"
    };

    function roundMoney(value) {
        return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
    }

    const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

    function formatPrice(value) {
        return currency.format(Number(value) || 0);
    }

    function escapeHTML(value) {
        const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
        return String(value ?? "").replace(/[&<>"']/g, char => entities[char]);
    }

    function webImages(list) {
        return list.filter(url => typeof url === "string" && /^https?:\/\//i.test(url));
    }

    /* Both APIs are mapped to one product shape. A null stock means "not reported". */
    function normalizeDummyProduct(raw) {
        const price = Number(raw?.price);
        if (!Number.isSafeInteger(raw?.id) || !raw.title || !raw.category || !(price >= 0)) return null;

        const discount = Math.min(Math.max(Number(raw.discountPercentage) || 0, 0), 100);
        const thumbnail = webImages([raw.thumbnail])[0] || "";
        const gallery = webImages(Array.isArray(raw.images) ? raw.images : []);
        const images = gallery.length ? gallery : webImages([thumbnail]);
        const reviews = Array.isArray(raw.reviews) ? raw.reviews : [];

        return {
            id: raw.id,
            title: String(raw.title),
            description: String(raw.description || ""),
            category: String(raw.category),
            brand: String(raw.brand || ""),
            tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
            listPrice: roundMoney(price),
            price: roundMoney(price * (1 - discount / 100)),
            discount,
            rating: Number(raw.rating) || 0,
            reviewCount: reviews.length,
            reviews: reviews.map(review => ({
                rating: Number(review.rating) || 0,
                comment: String(review.comment || ""),
                name: String(review.reviewerName || "Customer")
            })),
            stock: Number.isFinite(raw.stock) ? Math.max(0, Math.floor(raw.stock)) : null,
            thumbnail: thumbnail || images[0] || "",
            images,
            details: [
                ["Shipping", raw.shippingInformation],
                ["Warranty", raw.warrantyInformation],
                ["Returns", raw.returnPolicy]
            ].filter(([, value]) => value)
        };
    }

    function normalizeFakeStoreProduct(raw) {
        const id = Number(raw?.id);
        const price = Number(raw?.price);
        if (!Number.isSafeInteger(id) || !raw.title || !raw.category || !(price >= 0)) return null;

        const images = webImages([raw.image]);
        return {
            id: 10000 + id,
            title: String(raw.title).trim(),
            description: String(raw.description || ""),
            category: String(raw.category).toLowerCase(),
            brand: "",
            tags: [],
            listPrice: roundMoney(price),
            price: roundMoney(price),
            discount: 0,
            rating: Number(raw.rating?.rate) || 0,
            reviewCount: Number(raw.rating?.count) || 0,
            reviews: [],
            stock: null,
            thumbnail: images[0] || "",
            images,
            details: []
        };
    }

    function maxQuantity(product) {
        return product.stock === null || product.stock === undefined
            ? MAX_PER_ITEM
            : Math.min(product.stock, MAX_PER_ITEM);
    }

    function groupOf(product) {
        return Object.keys(GROUPS).find(key => GROUPS[key].categories.includes(product.category)) || null;
    }

    function compareRating(a, b) {
        return b.rating - a.rating || b.reviewCount - a.reviewCount;
    }

    function matchesQuery(product, query) {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const text = [product.title, product.brand, product.category.replaceAll("-", " "), ...product.tags]
            .join(" ")
            .toLowerCase();
        return words.every(word => text.includes(word));
    }

    function selectProducts(products, filters = {}, savedIds = []) {
        const { category, q = "", price, sale, stock, saved, sort = "featured" } = filters;
        const categories = GROUPS[category]?.categories;
        const band = PRICE_BANDS[price];

        const result = products.filter(product =>
            (!categories || categories.includes(product.category)) &&
            (!q || matchesQuery(product, q)) &&
            (!band || (product.price >= band.min && product.price < band.max)) &&
            (!sale || product.discount >= SALE_THRESHOLD) &&
            (!stock || maxQuantity(product) > 0) &&
            (!saved || savedIds.includes(product.id))
        );

        const comparators = {
            low: (a, b) => a.price - b.price,
            high: (a, b) => b.price - a.price,
            rating: compareRating,
            discount: (a, b) => b.discount - a.discount
        };
        return comparators[sort] ? result.sort(comparators[sort]) : result;
    }

    function calculateTotals(items, { express = false, firstOrder = false } = {}) {
        const subtotal = roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
        const discount = firstOrder ? roundMoney(subtotal * FIRST_ORDER_DISCOUNT) : 0;
        const tax = roundMoney((subtotal - discount) * TAX_RATE);
        const standard = subtotal === 0 || subtotal >= FREE_SHIPPING_FROM ? 0 : STANDARD_SHIPPING;
        const shipping = subtotal === 0 ? 0 : standard + (express ? EXPRESS_SURCHARGE : 0);

        return {
            subtotal,
            discount,
            tax,
            shipping,
            total: roundMoney(subtotal - discount + tax + shipping),
            untilFreeShipping: roundMoney(Math.max(0, FREE_SHIPPING_FROM - subtotal))
        };
    }

    /*
     * Bring a stored bag in line with the live catalogue. Items missing from the
     * catalogue are kept, because one of the two APIs may be down.
     */
    function reconcileCart(cart, products) {
        const byId = new Map(products.map(product => [product.id, product]));
        const changes = [];
        const items = [];

        for (const item of cart) {
            const product = byId.get(item.id);
            if (!product) {
                items.push(item);
                continue;
            }
            const limit = maxQuantity(product);
            if (limit === 0) {
                changes.push(`${product.title} is sold out and was removed from your bag.`);
                continue;
            }
            if (item.quantity > limit) {
                changes.push(`${product.title} is limited to ${limit}. Your bag was updated.`);
            }
            if (roundMoney(item.price) !== product.price) {
                changes.push(`The price of ${product.title} is now ${formatPrice(product.price)}.`);
            }
            items.push({
                id: product.id,
                title: product.title,
                price: product.price,
                image: product.thumbnail,
                quantity: Math.min(item.quantity, limit)
            });
        }
        return { items, changes };
    }

    function parseRoute(hash) {
        const [path, query = ""] = String(hash || "").replace(/^#/, "").split("?");
        const params = new URLSearchParams(query);

        if (path === "/shop") {
            const category = params.get("category");
            const price = params.get("price");
            const sort = params.get("sort");
            return {
                view: "shop",
                filters: {
                    category: Object.hasOwn(GROUPS, category || "") ? category : "",
                    q: (params.get("q") || "").trim(),
                    price: Object.hasOwn(PRICE_BANDS, price || "") ? price : "",
                    sort: Object.hasOwn(SORTS, sort || "") ? sort : "featured",
                    sale: params.get("sale") === "1",
                    stock: params.get("stock") === "1",
                    saved: params.get("saved") === "1"
                }
            };
        }

        const product = /^\/product\/(\d+)$/.exec(path);
        if (product) return { view: "product", id: Number(product[1]) };

        return { view: "home", anchor: path.startsWith("/") ? "" : path };
    }

    function shopHref(filters = {}) {
        const params = new URLSearchParams();
        for (const key of ["category", "q", "price", "sort"]) {
            if (filters[key] && filters[key] !== "featured") params.set(key, filters[key]);
        }
        for (const key of ["sale", "stock", "saved"]) {
            if (filters[key]) params.set(key, "1");
        }
        const query = params.toString();
        return "#/shop" + (query ? "?" + query : "");
    }

    return {
        GROUPS, PRICE_BANDS, SORTS, FREE_SHIPPING_FROM, STANDARD_SHIPPING, EXPRESS_SURCHARGE,
        FIRST_ORDER_DISCOUNT, MAX_PER_ITEM,
        roundMoney, formatPrice, escapeHTML,
        normalizeDummyProduct, normalizeFakeStoreProduct,
        maxQuantity, groupOf, compareRating, selectProducts,
        calculateTotals, reconcileCart, parseRoute, shopHref
    };
});
