/*
 * Everything CartLane keeps in the browser: bag, saved items, accounts, orders.
 * Storage and crypto are passed in, so the Node tests can use in-memory versions.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./core.js"));
    } else {
        root.CartLane = Object.assign(root.CartLane || {}, { createStore: factory(root.CartLane.core) });
    }
})(typeof self !== "undefined" ? self : this, function (core) {
    "use strict";

    const KEYS = {
        cart: "cartlane-cart",
        saved: "cartlane-saved",
        users: "cartlane-users",
        session: "cartlane-current-user",
        orders: "cartlane-orders"
    };
    const HASH_ITERATIONS = 600000;

    const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    const fromHex = hex => Uint8Array.from(hex.match(/../g) || [], pair => parseInt(pair, 16));
    const normalizeEmail = email => String(email || "").trim().toLowerCase();

    /* Accepts records written by earlier versions of the site. */
    function normalizeCartItem(item) {
        const id = Number(item?.id ?? item?.productId);
        const quantity = Math.floor(Number(item?.quantity ?? 1));
        const price = Number(item?.price ?? item?.discountedPrice);
        const title = String(item?.title ?? item?.name ?? "").trim();
        if (!Number.isSafeInteger(id) || id < 0 || !(quantity >= 1) || !(price >= 0) ||
            !Number.isFinite(price) || !title) return null;

        return {
            id,
            title,
            price: core.roundMoney(price),
            image: String(item.image ?? item.thumbnail ?? ""),
            quantity: Math.min(quantity, core.MAX_PER_ITEM)
        };
    }

    return function createStore({ storage, crypto, iterations = HASH_ITERATIONS }) {
        let cart = [];
        let saved = [];

        function read(key, fallback) {
            try {
                return JSON.parse(storage.getItem(key)) ?? fallback;
            } catch {
                return fallback;
            }
        }

        function readList(key) {
            const value = read(key, []);
            return Array.isArray(value) ? value.filter(Boolean) : [];
        }

        function write(key, value) {
            try {
                storage.setItem(key, JSON.stringify(value));
                return true;
            } catch {
                return false;
            }
        }

        function reload() {
            cart = readList(KEYS.cart).map(normalizeCartItem).filter(Boolean);
            saved = readList(KEYS.saved).filter(Number.isSafeInteger);
        }
        reload();

        /* Bag */

        function setCart(items) {
            cart = items;
            return write(KEYS.cart, cart);
        }

        /* Returns how many units were added, which can be fewer than requested. */
        function addToCart(product, quantity = 1) {
            const existing = cart.find(item => item.id === product.id);
            const current = existing?.quantity || 0;
            const next = Math.min(current + quantity, core.maxQuantity(product));
            if (next <= current) return 0;

            const item = {
                id: product.id,
                title: product.title,
                price: product.price,
                image: product.thumbnail,
                quantity: next
            };
            setCart(existing ? cart.map(entry => entry.id === product.id ? item : entry) : [...cart, item]);
            return next - current;
        }

        function setQuantity(id, quantity, limit = core.MAX_PER_ITEM) {
            const next = Math.min(quantity, limit);
            return setCart(next < 1
                ? cart.filter(item => item.id !== id)
                : cart.map(item => item.id === id ? { ...item, quantity: next } : item));
        }

        function reconcile(products) {
            const { items, changes } = core.reconcileCart(cart, products);
            setCart(items);
            return changes;
        }

        /* Saved items */

        function toggleSaved(id) {
            const adding = !saved.includes(id);
            saved = adding ? [...saved, id] : saved.filter(entry => entry !== id);
            write(KEYS.saved, saved);
            return adding;
        }

        /* Accounts */

        const getUsers = () => readList(KEYS.users);

        function currentUser() {
            const user = read(KEYS.session, null);
            return user && typeof user.email === "string" && user.email
                ? { name: String(user.name || ""), email: user.email, phone: String(user.phone || "") }
                : null;
        }

        function startSession({ name, email, phone }) {
            return write(KEYS.session, { name, email, phone: phone || "" });
        }

        function signOut() {
            try {
                storage.removeItem(KEYS.session);
            } catch { /* Storage is blocked, so there is no session to remove. */ }
        }

        async function derive(password, salt, rounds) {
            const key = await crypto.subtle.importKey(
                "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]
            );
            const bits = await crypto.subtle.deriveBits(
                { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256
            );
            return toHex(new Uint8Array(bits));
        }

        async function createCredentials(password) {
            const salt = crypto.getRandomValues(new Uint8Array(16));
            return { salt: toHex(salt), iterations, hash: await derive(password, salt, iterations) };
        }

        function assertCrypto() {
            if (!crypto?.subtle) {
                throw new Error("Accounts need a secure page. Open CartLane over HTTPS or on localhost.");
            }
        }

        async function register({ name, email, password, phone = "" }) {
            assertCrypto();
            const user = { name: name.trim(), email: normalizeEmail(email), phone: phone.trim() };
            if (!user.name) throw new Error("Enter your full name.");

            const credentials = await createCredentials(password);
            const users = getUsers();
            if (users.some(entry => entry.email === user.email)) {
                throw new Error("An account with this email already exists. Sign in instead.");
            }
            if (!write(KEYS.users, [...users, { ...user, credentials }]) || !startSession(user)) {
                throw new Error("Your browser is blocking storage, so the account could not be saved.");
            }
            return user;
        }

        async function signIn(email, password) {
            assertCrypto();
            const user = getUsers().find(entry => entry.email === normalizeEmail(email));
            const stored = user?.credentials;
            const valid = stored
                ? await derive(password, fromHex(stored.salt), stored.iterations) === stored.hash
                : Boolean(user) && typeof user.password === "string" && user.password === password;

            if (!valid) throw new Error("The email or password is incorrect.");
            if (!startSession(user)) {
                throw new Error("Your browser is blocking storage, so you could not be signed in.");
            }
            return currentUser();
        }

        /* Earlier versions stored passwords as plain text. Replace them with hashes. */
        async function upgradePasswords() {
            if (!crypto?.subtle) return 0;
            let upgraded = 0;
            for (const { email, password } of getUsers().filter(user => typeof user.password === "string")) {
                const credentials = await createCredentials(password);
                const users = getUsers().map(user => {
                    if (user.email !== email || user.password !== password) return user;
                    const { password: _removed, ...rest } = user;
                    return { ...rest, credentials };
                });
                if (write(KEYS.users, users)) upgraded++;
            }
            return upgraded;
        }

        /* Orders */

        function ordersFor(email) {
            return readList(KEYS.orders).filter(order => order.email === email);
        }

        function isFirstOrder() {
            const user = currentUser();
            return Boolean(user) && ordersFor(user.email).length === 0;
        }

        function totals(options = {}) {
            return core.calculateTotals(cart, { ...options, firstOrder: isFirstOrder() });
        }

        function placeOrder({ customer, phone, address, express }) {
            const user = currentUser();
            if (!user) throw new Error("Sign in to place your order.");
            if (!cart.length) throw new Error("Your bag is empty.");
            if (!customer.trim() || !phone.trim() || !address.trim()) {
                throw new Error("Enter your name, phone number and delivery address.");
            }

            const { untilFreeShipping: _unused, ...amounts } = totals({ express });
            const createdAt = new Date().toISOString();
            const suffix = toHex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase();
            const order = {
                id: `CL-${createdAt.slice(2, 10).replaceAll("-", "")}-${suffix}`,
                createdAt,
                customer: customer.trim(),
                email: user.email,
                phone: phone.trim(),
                address: address.trim(),
                delivery: express ? "Express delivery" : "Standard delivery",
                payment: "Cash on delivery",
                items: cart.map(item => ({ ...item })),
                ...amounts,
                status: "Received"
            };

            /* Save first. The bag is only emptied once the order exists. */
            if (!write(KEYS.orders, [order, ...readList(KEYS.orders)])) {
                throw new Error("Your order could not be saved. Free up browser storage and try again.");
            }
            setCart([]);
            return order;
        }

        return {
            KEYS,
            get cart() { return cart; },
            get saved() { return saved; },
            get cartCount() { return cart.reduce((sum, item) => sum + item.quantity, 0); },
            reload, addToCart, setQuantity, reconcile, toggleSaved,
            currentUser, register, signIn, signOut, upgradePasswords,
            ordersFor, isFirstOrder, totals, placeOrder
        };
    };
});
