/* CartLane user interface: routing, rendering and dialogs. */
(() => {
    "use strict";

    const { core, createStore } = window.CartLane;
    const { formatPrice, escapeHTML, shopHref, parseRoute } = core;

    const SOURCES = [
        {
            name: "DummyJSON",
            url: "https://dummyjson.com/products?limit=0",
            parse: data => data.products.map(core.normalizeDummyProduct)
        },
        {
            name: "Fake Store",
            url: "https://fakestoreapi.com/products",
            parse: data => data.map(core.normalizeFakeStoreProduct)
        }
    ];
    const REQUEST_TIMEOUT = 10000;
    const PAGE_SIZE = 24;

    const $ = id => document.getElementById(id);
    const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
    const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

    /* Reading window.localStorage can throw, so it is only touched inside the store's try blocks. */
    const store = createStore({
        storage: {
            getItem: key => localStorage.getItem(key),
            setItem: (key, value) => localStorage.setItem(key, value),
            removeItem: key => localStorage.removeItem(key)
        },
        crypto: window.crypto
    });

    let products = [];
    let status = "loading";
    let visibleCount = PAGE_SIZE;
    let checkoutAfterSignIn = false;
    let lastOrder = null;

    const findProduct = id => products.find(product => product.id === id);

    /* ---------- Toast ---------- */

    const toast = $("toast");
    let toastTimer;

    function showToast(message, action) {
        /* Re-opening the popover places it above any dialog opened since. */
        hideToast();
        toast.showPopover?.();
        toast.textContent = message;
        if (action) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = action.label;
            button.addEventListener("click", () => {
                hideToast();
                action.run();
            });
            toast.append(button);
        }
        toastTimer = setTimeout(hideToast, 5000);
    }

    function hideToast() {
        clearTimeout(toastTimer);
        if (toast.matches(":popover-open")) toast.hidePopover();
    }

    /* ---------- Catalogue ---------- */

    async function loadSource({ name, url, parse }) {
        const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
        if (!response.ok) throw new Error(`${name} answered with status ${response.status}`);
        return parse(await response.json()).filter(Boolean);
    }

    async function loadCatalogue() {
        status = "loading";
        render();

        /* The stores are independent: one can fail while the other still sells. */
        const results = await Promise.allSettled(SOURCES.map(loadSource));
        results.forEach((result, index) => {
            if (result.status === "rejected") {
                console.warn(`${SOURCES[index].name} products are unavailable:`, result.reason);
            }
        });
        products = results.flatMap(result => result.value || []);
        status = products.length ? "ready" : "error";

        if (status === "ready") {
            const changes = store.reconcile(products);
            if (changes.length) {
                showToast(changes.length === 1 ? changes[0] : `${changes.length} items in your bag were updated.`);
            }
        }
        render();
        renderCart();
        restoreScroll();
    }

    /* ---------- Product cards ---------- */

    function ratingMarkup(product) {
        return `<span class="rating">${icon("star")}<span class="visually-hidden">Rated </span>${product.rating.toFixed(1)}
            <span class="muted">(${plural(product.reviewCount, "review")})</span></span>`;
    }

    function priceMarkup(product) {
        return product.discount >= 1
            ? `<span class="price">${formatPrice(product.price)}</span>
               <s class="muted"><span class="visually-hidden">Was </span>${formatPrice(product.listPrice)}</s>`
            : `<span class="price">${formatPrice(product.price)}</span>`;
    }

    function saveButton(product) {
        const saved = store.saved.includes(product.id);
        return `<button class="save-button" type="button" data-save="${product.id}" aria-pressed="${saved}"
            aria-label="Save ${escapeHTML(product.title)}">${icon("heart")}</button>`;
    }

    function cardMarkup(product) {
        const soldOut = core.maxQuantity(product) === 0;
        const title = escapeHTML(product.title);
        return `
            <article class="card">
                <a class="card-link" href="#/product/${product.id}">
                    <span class="card-image">
                        <img src="${escapeHTML(product.thumbnail)}" alt="" width="300" height="300" loading="lazy" decoding="async">
                        ${product.discount >= 1 ? `<span class="badge">${Math.round(product.discount)}% off</span>` : ""}
                    </span>
                    <h3>${title}</h3>
                </a>
                ${saveButton(product)}
                ${ratingMarkup(product)}
                <div class="card-footer">
                    <div>${priceMarkup(product)}</div>
                    <button class="button secondary small" type="button" data-add="${product.id}"
                        aria-label="${soldOut ? "Sold out" : "Add to bag"}: ${title}" ${soldOut ? "disabled" : ""}>${soldOut ? "Sold out" : "Add"}</button>
                </div>
            </article>`;
    }

    function fillGrid(grid, items, placeholders = 4) {
        grid.setAttribute("aria-busy", String(status === "loading"));
        if (status === "loading") {
            grid.innerHTML = '<div class="card skeleton" aria-hidden="true"></div>'.repeat(placeholders);
        } else if (status === "error") {
            grid.innerHTML = `
                <div class="empty">
                    <h3>Products could not be loaded</h3>
                    <p>Check your internet connection, then try again.</p>
                    <button class="button" type="button" data-retry>Try again</button>
                </div>`;
        } else {
            grid.innerHTML = items.map(cardMarkup).join("");
        }
    }

    /* ---------- Views ---------- */

    function renderHome() {
        const available = products.filter(product => core.maxQuantity(product) > 0);
        const byReviews = [...available].sort((a, b) => b.reviewCount - a.reviewCount || b.rating - a.rating);
        const onSale = core.selectProducts(products, { sale: true }).length;

        fillGrid($("topRatedGrid"), [...available].sort(core.compareRating).slice(0, 8), 8);
        fillGrid($("mostReviewedGrid"), byReviews.slice(0, 4));
        if (onSale) $("offerText").textContent = `${plural(onSale, "piece")} at 10% off or more.`;

        $("categoryGrid").innerHTML = Object.entries(core.GROUPS).map(([key, group]) => {
            const items = core.selectProducts(products, { category: key, sort: "rating" });
            if (status === "ready" && !items.length) return "";
            return `
                <a class="category" href="${shopHref({ category: key })}">
                    <span class="category-image">${items[0]
                        ? `<img src="${escapeHTML(items[0].thumbnail)}" alt="" width="160" height="160" loading="lazy" decoding="async">`
                        : ""}</span>
                    <span class="category-name">${escapeHTML(group.title)}</span>
                    <span class="muted">${items.length ? plural(items.length, "product") : "&nbsp;"}</span>
                </a>`;
        }).join("");
    }

    function shopTitle(filters) {
        if (filters.saved) return "Saved items";
        if (filters.q) return `Results for “${filters.q}”`;
        if (filters.category) return core.GROUPS[filters.category].title;
        return filters.sale ? "Special offers" : "All products";
    }

    function renderShop(filters) {
        const matches = core.selectProducts(products, filters, store.saved);
        const shown = matches.slice(0, visibleCount);
        const title = shopTitle(filters);

        $("shopTitle").textContent = title;
        $("shopCount").textContent = status === "ready" ? plural(matches.length, "product") : "";

        $("categoryChips").innerHTML = [["", { title: "All" }], ...Object.entries(core.GROUPS)]
            .map(([key, group]) => `<a class="chip" href="${escapeHTML(shopHref({ ...filters, category: key }))}"
                ${filters.category === key ? 'aria-current="true"' : ""}>${escapeHTML(group.title)}</a>`)
            .join("");
        const chips = $("categoryChips");
        const active = chips.querySelector("[aria-current]");
        chips.scrollLeft = active.offsetLeft - (chips.clientWidth - active.offsetWidth) / 2;

        const form = $("filterForm");
        form.elements.price.value = filters.price;
        form.elements.sort.value = filters.sort;
        form.elements.sale.checked = filters.sale;
        form.elements.stock.checked = filters.stock;
        $("clearFilters").hidden = !(filters.price || filters.sale || filters.stock || filters.q || filters.category);
        $("clearFilters").href = shopHref({ saved: filters.saved });

        fillGrid($("shopGrid"), shown, 8);
        $("loadMore").hidden = shown.length >= matches.length;
        $("shopEmpty").hidden = status !== "ready" || matches.length > 0;
        $("shopEmpty").innerHTML = filters.saved && !store.saved.length
            ? `<h2>Nothing saved yet</h2><p>Select the heart on a product to keep it here.</p>
               <a class="button" href="#/shop">Browse products</a>`
            : `<h2>No products match</h2><p>Try a different word or remove a filter.</p>
               <a class="button" href="${shopHref({ saved: filters.saved })}">Clear filters</a>`;
        return title;
    }

    function stockText(product) {
        if (product.stock === null) return "Available";
        if (product.stock === 0) return "Sold out";
        return product.stock <= 5 ? `Only ${product.stock} left` : "In stock";
    }

    function renderProduct(id) {
        const view = $("productView");
        const product = findProduct(id);

        if (status !== "ready") {
            view.innerHTML = '<div class="product-grid"></div>';
            fillGrid(view.firstElementChild, []);
            return "Product";
        }
        if (!product) {
            view.innerHTML = `
                <div class="empty">
                    <h1 tabindex="-1">This product is not available</h1>
                    <p>It may have been removed, or its store is not answering right now.</p>
                    <a class="button" href="#/shop">Browse products</a>
                </div>`;
            return "Product not available";
        }

        const groupKey = core.groupOf(product);
        const title = escapeHTML(product.title);
        const limit = core.maxQuantity(product);
        const related = core.selectProducts(products, { category: groupKey, sort: "rating", stock: true })
            .filter(item => item.id !== product.id)
            .sort((a, b) => (b.category === product.category) - (a.category === product.category))
            .slice(0, 4);

        view.innerHTML = `
            <nav class="breadcrumb" aria-label="Breadcrumb">
                <a href="#/shop">Shop</a>
                ${groupKey ? `<a href="${shopHref({ category: groupKey })}">${escapeHTML(core.GROUPS[groupKey].title)}</a>` : ""}
            </nav>
            <div class="product">
                <div class="gallery">
                    <div class="gallery-main"><img id="galleryImage" src="${escapeHTML(product.images[0] || "")}" alt="${title}" width="600" height="600"></div>
                    ${product.images.length > 1 ? `<div class="gallery-thumbs">${product.images.map((url, index) => `
                        <button type="button" data-image="${escapeHTML(url)}" aria-label="Show image ${index + 1}" aria-pressed="${index === 0}">
                            <img src="${escapeHTML(url)}" alt="" width="72" height="72" loading="lazy">
                        </button>`).join("")}</div>` : ""}
                </div>
                <div class="product-info">
                    ${product.brand ? `<p class="muted">${escapeHTML(product.brand)}</p>` : ""}
                    <h1 tabindex="-1">${title}</h1>
                    ${ratingMarkup(product)}
                    <p class="product-price">${priceMarkup(product)}</p>
                    <p class="product-description">${escapeHTML(product.description)}</p>
                    <p class="stock" data-low="${product.stock !== null && product.stock <= 5}">${stockText(product)}</p>
                    <form class="buy" data-buy="${product.id}">
                        <label>Quantity
                            <select name="quantity" ${limit ? "" : "disabled"}>${Array.from({ length: limit }, (_, index) =>
                                `<option>${index + 1}</option>`).join("")}</select>
                        </label>
                        <button class="button" type="submit" ${limit ? "" : "disabled"}>${limit ? "Add to bag" : "Sold out"}</button>
                        ${saveButton(product)}
                    </form>
                    ${product.details.length ? `<dl class="facts">${product.details.map(([label, value]) =>
                        `<div><dt>${label}</dt><dd>${escapeHTML(value)}</dd></div>`).join("")}</dl>` : ""}
                </div>
            </div>
            ${product.reviews.length ? `
                <section class="product-section">
                    <h2>Reviews</h2>
                    <ul class="reviews">${product.reviews.map(review => `
                        <li><span class="rating">${icon("star")}<span class="visually-hidden">Rated </span>${review.rating}</span>
                            <p>${escapeHTML(review.comment)}</p><span class="muted">${escapeHTML(review.name)}</span></li>`).join("")}</ul>
                </section>` : ""}
            ${related.length ? `
                <section class="product-section">
                    <h2>You may also like</h2>
                    <div class="product-grid">${related.map(cardMarkup).join("")}</div>
                </section>` : ""}`;
        return product.title;
    }

    /* ---------- Router ---------- */

    const scrollPositions = new Map();
    let currentHash = location.hash;
    let linkClicked = false;

    history.scrollRestoration = "manual";

    function render() {
        const route = parseRoute(location.hash);
        $("homeView").hidden = route.view !== "home";
        $("shopView").hidden = route.view !== "shop";
        $("productView").hidden = route.view !== "product";

        let title = "Everyday favorites";
        if (route.view === "home") renderHome();
        if (route.view === "shop") title = renderShop(route.filters);
        if (route.view === "product") title = renderProduct(route.id);
        document.title = `${title} | CartLane`;

        const query = route.view === "shop" ? route.filters.q : "";
        if (document.activeElement !== $("searchInput")) $("searchInput").value = query;
        return route;
    }

    function scrollToAnchor(id, behavior = "auto") {
        const target = id && $(id);
        if (!target) return false;
        if (target.tagName === "DETAILS") target.open = true;
        target.scrollIntoView({ behavior });
        return true;
    }

    function restoreScroll() {
        const { anchor } = parseRoute(location.hash);
        if (scrollPositions.has(location.hash)) {
            window.scrollTo({ top: scrollPositions.get(location.hash).top, behavior: "instant" });
        } else {
            scrollToAnchor(anchor, "instant");
        }
    }

    function handleNavigation() {
        const previous = parseRoute(currentHash);
        scrollPositions.set(currentHash, { top: lastScroll, count: visibleCount });
        const isNew = linkClicked;
        linkClicked = false;
        currentHash = location.hash;
        if (isNew) scrollPositions.delete(currentHash);

        visibleCount = scrollPositions.get(currentHash)?.count || PAGE_SIZE;
        closeMenu();
        const route = render();

        /* Changing a filter keeps the shopper where they are. */
        if (isNew && route.view === "shop" && previous.view === "shop") return;
        if (!isNew) return restoreScroll();
        if (scrollToAnchor(route.anchor, previous.view === "home" ? "auto" : "instant")) return;

        window.scrollTo({ top: 0, behavior: "instant" });
        const heading = route.view === "home" ? $("main") : document.querySelector(`#${route.view}View h1`);
        heading?.focus({ preventScroll: true });
    }

    /* The scroll position is read while scrolling, because it changes before hashchange fires. */
    let lastScroll = 0;
    addEventListener("scroll", () => {
        if (location.hash === currentHash) lastScroll = window.scrollY;
    }, { passive: true });
    addEventListener("hashchange", handleNavigation);

    function replaceRoute(filters) {
        history.replaceState(null, "", shopHref(filters));
        currentHash = location.hash;
        visibleCount = PAGE_SIZE;
        render();
    }

    function navigate(href) {
        if (location.hash === href) return;
        linkClicked = true;
        location.hash = href;
    }

    /* ---------- Search and filters ---------- */

    let searchTimer;

    function runSearch() {
        clearTimeout(searchTimer);
        const q = $("searchInput").value.trim();
        const route = parseRoute(location.hash);
        if (route.view === "shop") {
            if (q !== route.filters.q) replaceRoute({ ...route.filters, q });
        } else if (q) {
            history.pushState(null, "", shopHref({ q }));
            scrollPositions.set(currentHash, { top: lastScroll, count: visibleCount });
            replaceRoute({ q });
            window.scrollTo({ top: 0, behavior: "instant" });
        }
    }

    $("searchInput").addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(runSearch, 250);
    });
    $("searchForm").addEventListener("submit", event => {
        event.preventDefault();
        runSearch();
        $("searchInput").blur();
    });

    $("priceSelect").insertAdjacentHTML("beforeend", Object.entries(core.PRICE_BANDS)
        .map(([value, band]) => `<option value="${value}">${band.label}</option>`).join(""));
    $("sortSelect").innerHTML = Object.entries(core.SORTS)
        .map(([value, label]) => `<option value="${value}">${label}</option>`).join("");

    $("filterForm").addEventListener("change", event => {
        const { elements } = event.currentTarget;
        replaceRoute({
            ...parseRoute(location.hash).filters,
            price: elements.price.value,
            sort: elements.sort.value,
            sale: elements.sale.checked,
            stock: elements.stock.checked
        });
    });
    $("filterForm").addEventListener("submit", event => event.preventDefault());

    $("loadMore").addEventListener("click", () => {
        const firstNew = visibleCount;
        visibleCount += PAGE_SIZE;
        render();
        $("shopGrid").children[firstNew]?.querySelector("a").focus({ preventScroll: true });
    });

    /* ---------- Bag ---------- */

    function totalsMarkup(totals) {
        const row = (label, value, className = "") =>
            `<div class="${className}"><dt>${label}</dt><dd>${value}</dd></div>`;
        return row("Subtotal", formatPrice(totals.subtotal)) +
            (totals.discount ? row("First order, 15% off", "−" + formatPrice(totals.discount)) : "") +
            row("Tax (8%)", formatPrice(totals.tax)) +
            row("Shipping", totals.shipping ? formatPrice(totals.shipping) : "Free") +
            row("Total", formatPrice(totals.total), "grand-total");
    }

    function renderCart() {
        const { cart, cartCount } = store;
        const totals = store.totals();

        $("cartCount").textContent = cartCount;
        $("cartCount").hidden = !cartCount;
        $("openCart").setAttribute("aria-label", `Bag, ${plural(cartCount, "item")}`);
        $("cartTitle").textContent = cartCount ? `Your bag (${cartCount})` : "Your bag";
        $("cartSummary").hidden = !cart.length;

        $("cartItems").innerHTML = cart.length ? cart.map(item => {
            const title = escapeHTML(item.title);
            const product = findProduct(item.id);
            const limit = product ? core.maxQuantity(product) : core.MAX_PER_ITEM;
            return `
                <article class="cart-item">
                    <img src="${escapeHTML(item.image)}" alt="" width="72" height="72">
                    <div>
                        <h3><a href="#/product/${item.id}">${title}</a></h3>
                        <div class="quantity">
                            <button class="icon-button" type="button" data-quantity="-1" data-id="${item.id}" aria-label="Remove one ${title}">${icon("minus")}</button>
                            <span aria-label="Quantity">${item.quantity}</span>
                            <button class="icon-button" type="button" data-quantity="1" data-id="${item.id}" aria-label="Add one ${title}" ${item.quantity >= limit ? "disabled" : ""}>${icon("plus")}</button>
                            <button class="text-link" type="button" data-remove="${item.id}" aria-label="Remove ${title}">Remove</button>
                        </div>
                    </div>
                    <strong>${formatPrice(item.price * item.quantity)}</strong>
                </article>`;
        }).join("") : `
            <div class="empty">
                <h3>Your bag is empty</h3>
                <p>Products you add will show up here.</p>
                <a class="button" href="#/shop">Browse products</a>
            </div>`;

        $("cartTotals").innerHTML = totalsMarkup(totals);
        $("shippingProgress").value = Math.min(100, totals.subtotal / core.FREE_SHIPPING_FROM * 100);
        $("shippingNote").textContent = totals.untilFreeShipping
            ? `Add ${formatPrice(totals.untilFreeShipping)} more for free standard shipping.`
            : "Standard shipping is free on this order.";
        $("discountNote").textContent = store.currentUser() ? "" : "First order? 15% comes off after you sign in.";
    }

    function addToBag(id, quantity = 1) {
        const product = findProduct(id);
        if (!product) return;
        const added = store.addToCart(product, quantity);
        renderCart();
        const viewBag = { label: "View bag", run: () => openDialog($("cartDialog")) };
        if (added) {
            showToast(added < quantity
                ? `Only ${added} more could be added.`
                : `${product.title} added to your bag.`, viewBag);
        } else {
            showToast(`Your bag already has the most we can sell of ${product.title}.`, viewBag);
        }
    }

    function changeQuantity(id, change) {
        const item = store.cart.find(entry => entry.id === id);
        const product = findProduct(id);
        if (!item) return;
        store.setQuantity(id, item.quantity + change, product ? core.maxQuantity(product) : undefined);
        renderCart();

        /* The list was redrawn, so put keyboard focus back on the same control. */
        const button = $("cartItems").querySelector(`[data-id="${id}"][data-quantity="${change}"]:not(:disabled)`) ||
            $("cartItems").querySelector(`[data-id="${id}"]:not(:disabled)`) ||
            $("cartDialog").querySelector("[data-close]");
        button.focus();
    }

    function toggleSaved(id) {
        const saved = store.toggleSaved(id);
        renderSavedCount();
        document.querySelectorAll(`[data-save="${id}"]`).forEach(button => button.setAttribute("aria-pressed", saved));
        const route = parseRoute(location.hash);
        if (route.view === "shop" && route.filters.saved) {
            renderShop(route.filters);
            $("shopTitle").focus({ preventScroll: true });
        }
    }

    function renderSavedCount() {
        const count = store.saved.length;
        $("savedCount").textContent = count;
        $("savedCount").hidden = !count;
        $("savedLink").setAttribute("aria-label", `Saved items, ${count}`);
    }

    /* ---------- Dialogs ---------- */

    function openDialog(dialog) {
        hideToast();
        document.querySelectorAll("dialog[open]").forEach(open => open !== dialog && open.close());
        if (!dialog.open) dialog.showModal();
    }

    document.querySelectorAll("dialog").forEach(dialog => {
        /* Track the press as well, so dragging a text selection outside does not close the form. */
        let pressedBackdrop = false;
        dialog.addEventListener("pointerdown", event => { pressedBackdrop = event.target === dialog; });
        dialog.addEventListener("click", event => {
            const pressedClose = event.target.closest("[data-close], a[href^='#']");
            if (pressedClose || (pressedBackdrop && event.target === dialog)) dialog.close();
        });
    });

    /* ---------- Checkout ---------- */

    const orderForm = $("orderForm");
    const isExpress = () => orderForm.elements.delivery.value === "express";

    function renderCheckout() {
        const standard = store.totals({ express: false }).shipping;
        $("standardPrice").textContent = standard ? formatPrice(standard) : "Free";
        $("expressPrice").textContent = formatPrice(standard + core.EXPRESS_SURCHARGE);
        $("checkoutItems").innerHTML = store.cart.map(item =>
            `<li><span>${escapeHTML(item.title)} × ${item.quantity}</span><span>${formatPrice(item.price * item.quantity)}</span></li>`
        ).join("");
        $("checkoutTotals").innerHTML = totalsMarkup(store.totals({ express: isExpress() }));
    }

    function startCheckout() {
        if (!store.cart.length) return;
        const user = store.currentUser();
        if (!user) {
            openAccount("login", "Sign in or create an account to place your order.");
            checkoutAfterSignIn = true;
            return;
        }

        const [previous] = store.ordersFor(user.email);
        orderForm.reset();
        orderForm.elements.customer.value = user.name;
        orderForm.elements.phone.value = user.phone || previous?.phone || "";
        orderForm.elements.address.value = previous?.address || "";
        $("checkoutEmail").textContent = `Ordering as ${user.email}`;
        $("checkoutError").textContent = "";
        $("checkoutTitle").textContent = "Checkout";
        orderForm.hidden = false;
        $("orderSuccess").hidden = true;
        renderCheckout();
        openDialog($("checkoutDialog"));
    }

    orderForm.addEventListener("change", renderCheckout);
    orderForm.addEventListener("submit", event => {
        event.preventDefault();
        const { customer, phone, address } = orderForm.elements;
        try {
            lastOrder = store.placeOrder({
                customer: customer.value,
                phone: phone.value,
                address: address.value,
                express: isExpress()
            });
        } catch (error) {
            $("checkoutError").textContent = error.message;
            return;
        }
        orderForm.reset();
        orderForm.hidden = true;
        $("orderSuccess").hidden = false;
        $("checkoutTitle").textContent = "Thank you";
        $("successText").textContent =
            `Order ${lastOrder.id}, ${formatPrice(lastOrder.total)}. ${lastOrder.delivery}, ${lastOrder.payment.toLowerCase()}.`;
        $("successHeading").focus();
        renderCart();
    });
    $("checkoutButton").addEventListener("click", startCheckout);
    $("successInvoice").addEventListener("click", () => lastOrder && openInvoice(lastOrder));

    /* ---------- Account ---------- */

    const loginForm = $("loginForm");
    const registerForm = $("registerForm");

    function showAuthForm(mode) {
        loginForm.hidden = mode !== "login";
        registerForm.hidden = mode !== "register";
        $("signedInView").hidden = true;
        $("accountTitle").textContent = mode === "login" ? "Sign in" : "Create an account";
        for (const form of [loginForm, registerForm]) form.querySelector(".form-error").textContent = "";
    }

    function renderAccount() {
        const user = store.currentUser();
        if (!user) return showAuthForm("login");

        loginForm.hidden = true;
        registerForm.hidden = true;
        $("signedInView").hidden = false;
        $("accountTitle").textContent = "Your account";
        $("accountIntro").textContent = `Signed in as ${user.email}`;

        const orders = store.ordersFor(user.email);
        $("orderHistory").innerHTML = "<h3>Orders</h3>" + (orders.length ? orders.map(order => {
            const items = Array.isArray(order.items) ? order.items : [];
            return `
                <article class="order">
                    <header><strong>${escapeHTML(order.id)}</strong><strong>${formatPrice(order.total)}</strong></header>
                    <p class="muted">${formatDate(order.createdAt)}, ${escapeHTML(order.status)}</p>
                    <p>${items.map(item => `${escapeHTML(item.title)} × ${Number(item.quantity) || 1}`).join(", ")}</p>
                    <button class="text-link" type="button" data-reorder="${escapeHTML(order.id)}">Buy again</button>
                    <button class="text-link" type="button" data-invoice="${escapeHTML(order.id)}">View invoice</button>
                </article>`;
        }).join("") : '<p class="muted">You have not placed an order yet.</p>');
    }

    function openAccount(mode = "login", intro = "Sign in to check out and see your orders.") {
        checkoutAfterSignIn = false;
        $("accountIntro").textContent = intro;
        renderAccount();
        if (!store.currentUser()) showAuthForm(mode);
        openDialog($("accountDialog"));
    }

    function handleAuth(form, authenticate) {
        form.addEventListener("submit", async event => {
            event.preventDefault();
            const button = form.querySelector("[type=submit]");
            const error = form.querySelector(".form-error");
            error.textContent = "";
            button.disabled = true;
            try {
                await authenticate(Object.fromEntries(new FormData(form)));
                form.reset();
                renderCart();
                const continueToCheckout = checkoutAfterSignIn && $("accountDialog").open;
                checkoutAfterSignIn = false;
                if (continueToCheckout) startCheckout();
                else renderAccount();
            } catch (failure) {
                error.textContent = failure.message;
            } finally {
                button.disabled = false;
            }
        });
    }
    handleAuth(loginForm, ({ email, password }) => store.signIn(email, password));
    handleAuth(registerForm, details => store.register(details));

    $("openAccount").addEventListener("click", () => openAccount());
    $("accountDialog").addEventListener("close", () => {
        checkoutAfterSignIn = false;
        loginForm.reset();
        registerForm.reset();
    });
    $("signOut").addEventListener("click", () => {
        store.signOut();
        orderForm.reset();
        lastOrder = null;
        $("accountIntro").textContent = "You are signed out.";
        renderAccount();
        renderCart();
    });

    function buyAgain(order) {
        const added = (order.items || []).reduce((sum, item) => {
            const product = findProduct(item.id);
            return sum + (product ? store.addToCart(product, Number(item.quantity) || 1) : 0);
        }, 0);
        renderCart();
        if (added) openDialog($("cartDialog"));
        else showToast("None of these products can be added right now.");
    }

    /* ---------- Invoice ---------- */

    function formatDate(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? ""
            : date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    }

    function openInvoice(order) {
        const page = window.open("", "_blank", "width=820,height=900");
        if (!page) {
            showToast("Allow pop-ups for this site to view the invoice.");
            return;
        }
        const rows = (order.items || []).map(item => {
            const quantity = Number(item.quantity) || 1;
            return `<tr><td>${escapeHTML(item.title)}</td><td>${quantity}</td><td>${formatPrice(item.price)}</td>
                <td>${formatPrice(item.price * quantity)}</td></tr>`;
        }).join("");
        const summary = [
            ["Subtotal", formatPrice(order.subtotal)],
            order.discount ? ["First-order discount", "−" + formatPrice(order.discount)] : null,
            ["Tax", formatPrice(order.tax)],
            ["Shipping", formatPrice(order.shipping)],
            ["Total", formatPrice(order.total)]
        ].filter(Boolean).map(([label, value]) => `<tr><td colspan="3">${label}</td><td>${value}</td></tr>`).join("");

        page.document.write(`<!DOCTYPE html>
            <html lang="en"><head><meta charset="UTF-8"><title>Invoice ${escapeHTML(order.id)}</title><style>
                body { font: 15px/1.5 "DM Sans", Arial, sans-serif; color: #30231e; max-width: 720px; margin: 40px auto; padding: 0 20px; }
                h1 { font: 700 30px "Playfair Display", Georgia, serif; }
                .meta { display: flex; justify-content: space-between; gap: 30px; margin: 30px 0; }
                address { font-style: normal; white-space: pre-line; }
                table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
                th, td { text-align: left; padding: 10px 0; border-bottom: 1px solid #ddd; }
                th:nth-child(n+2), td:nth-child(n+2) { text-align: right; }
                tfoot td { border: 0; padding: 5px 0; }
                tfoot tr:last-child { font-weight: 700; font-size: 18px; }
                button { font: inherit; padding: 9px 16px; } @media print { button { display: none; } }
            </style></head><body>
                <h1>CartLane</h1>
                <div class="meta">
                    <div>Invoice ${escapeHTML(order.id)}<br>${formatDate(order.createdAt)}<br>${escapeHTML(order.payment)}<br>${escapeHTML(order.delivery)}</div>
                    <address>${[order.customer, order.email, order.phone, order.address].filter(Boolean).map(escapeHTML).join("\n")}</address>
                </div>
                <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
                    <tbody>${rows}</tbody><tfoot>${summary}</tfoot></table>
                <p><button type="button">Print</button></p>
            </body></html>`);
        page.document.close();
        page.document.querySelector("button").addEventListener("click", () => page.print());
        page.focus();
    }

    /* ---------- Header ---------- */

    function closeMenu() {
        $("siteNav").classList.remove("open");
        $("menuToggle").setAttribute("aria-expanded", "false");
    }

    $("menuToggle").addEventListener("click", () => {
        const open = $("siteNav").classList.toggle("open");
        $("menuToggle").setAttribute("aria-expanded", String(open));
    });
    $("openCart").addEventListener("click", () => {
        renderCart();
        openDialog($("cartDialog"));
    });

    function renderThemeToggle() {
        const dark = document.documentElement.dataset.theme === "dark";
        $("themeToggle").querySelector("use").setAttribute("href", dark ? "#i-sun" : "#i-moon");
        $("themeToggle").setAttribute("aria-label", dark ? "Use light theme" : "Use dark theme");
    }

    $("themeToggle").addEventListener("click", () => {
        const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = theme;
        try {
            localStorage.setItem("cartlane-theme", theme);
        } catch { /* Storage is blocked. The theme lasts until the page closes. */ }
        renderThemeToggle();
    });

    /* ---------- Page-wide events ---------- */

    document.addEventListener("click", event => {
        const link = event.target.closest("a[href^='#']");
        if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            const href = link.getAttribute("href");
            closeMenu();
            if (href === "#main") {
                event.preventDefault();
                $("main").focus();
            } else if (href === location.hash) {
                event.preventDefault();
                if (!scrollToAnchor(parseRoute(href).anchor)) window.scrollTo({ top: 0 });
            } else {
                linkClicked = true;
            }
            return;
        }

        const button = event.target.closest("button");
        if (!button) return;
        const { add, save, quantity, id, remove, image, reorder, invoice, auth, retry } = button.dataset;

        if (add) addToBag(Number(add));
        else if (save) toggleSaved(Number(save));
        else if (quantity) changeQuantity(Number(id), Number(quantity));
        else if (remove) {
            store.setQuantity(Number(remove), 0);
            renderCart();
            $("cartDialog").querySelector("[data-close]").focus();
        } else if (image) {
            $("galleryImage").src = image;
            button.parentElement.querySelectorAll("button").forEach(thumb =>
                thumb.setAttribute("aria-pressed", String(thumb === button)));
        } else if (reorder || invoice) {
            const user = store.currentUser();
            const order = user && store.ordersFor(user.email).find(entry => entry.id === (reorder || invoice));
            if (order && reorder) buyAgain(order);
            else if (order) openInvoice(order);
        } else if (auth) showAuthForm(auth);
        else if (retry !== undefined) loadCatalogue();
    });

    document.addEventListener("submit", event => {
        const form = event.target.closest("[data-buy]");
        if (!form) return;
        event.preventDefault();
        addToBag(Number(form.dataset.buy), Number(form.elements.quantity.value));
    });

    /* Image errors do not bubble, so listen in the capture phase. */
    document.addEventListener("error", event => {
        if (event.target.tagName === "IMG") event.target.classList.add("broken");
    }, true);

    $("newsletterForm").addEventListener("submit", event => {
        event.preventDefault();
        event.target.reset();
        $("newsletterMessage").textContent = "Thanks. This demo does not send email, so your address was not stored.";
    });

    /* Keep open tabs in step. */
    addEventListener("storage", event => {
        if (event.key !== null && !Object.values(store.KEYS).includes(event.key)) return;
        store.reload();
        renderCart();
        renderSavedCount();
        if (!$("checkoutDialog").open || orderForm.hidden) return;
        if (store.cart.length && store.currentUser()) renderCheckout();
        else $("checkoutDialog").close();
    });

    renderThemeToggle();
    renderSavedCount();
    renderCart();
    loadCatalogue();
    store.upgradePasswords().catch(error => console.warn("Stored passwords could not be upgraded:", error));
})();
