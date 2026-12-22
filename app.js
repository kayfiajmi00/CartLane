const API_URL = "https://dummyjson.com/products?limit=0";
const FAKE_STORE_API_URL = "https://fakestoreapi.com/products";

const CART_KEY = "cartlane-cart";
const THEME_KEY = "cartlane-theme";

const groups = {
    electronics: {
        title: "Electronics",
        categories: [
            "smartphones",
            "laptops",
            "mobile-accessories",
            "tablets",
            "electronics"
        ]
    },

    jewelry: {
        title: "Jewelry",
        categories: [
            "womens-jewellery",
            "mens-watches",
            "womens-watches",
            "jewelery"
        ]
    },

    mens: {
        title: "Men's Clothing",
        categories: [
            "mens-shirts",
            "mens-shoes",
            "men's clothing"
        ]
    },

    womens: {
        title: "Women's Clothing",
        categories: [
            "tops",
            "womens-dresses",
            "womens-shoes",
            "women's clothing"
        ]
    },

    accessories: {
        title: "Bags & Accessories",
        categories: [
            "womens-bags",
            "mens-bags",
            "sunglasses",
            "accessories"
        ]
    },

    groceries: {
        title: "Groceries & Fresh Finds",
        categories: ["groceries"]
    }
};

// DOM ELEMENTS

const featuredGrid = document.getElementById("featuredGrid");
const homeShelves = document.getElementById("homeShelves");

const allProducts = document.getElementById("allProducts");
const productGrid = document.getElementById("productGrid");

const listingTitle = document.getElementById("listingTitle");
const resultsCount = document.getElementById("resultsCount");
const emptyMessage = document.getElementById("emptyMessage");

const searchInput = document.getElementById("searchInput");
const sortSelect = document.getElementById("sortSelect");
const filterButtons = document.getElementById("filterButtons");

const themeToggle = document.getElementById("themeToggle");

const cartDrawer = document.getElementById("cartDrawer");
const cartOverlay = document.getElementById("cartOverlay");
const openCartButton = document.getElementById("openCart");
const closeCartButton = document.getElementById("closeCart");

const cartItems = document.getElementById("cartItems");
const cartSummary = document.getElementById("cartSummary");

const cartCount = document.getElementById("cartCount");
const drawerCount = document.getElementById("drawerCount");

const subtotalElement = document.getElementById("subtotal");
const taxElement = document.getElementById("tax");
const shippingElement = document.getElementById("shipping");
const totalElement = document.getElementById("total");
const shippingNote = document.getElementById("shippingNote");

const checkoutButton = document.getElementById("checkoutButton");
const checkoutModal = document.getElementById("checkoutModal");
const closeModal = document.getElementById("closeModal");

const checkoutForm = document.getElementById("checkoutForm");
const orderForm = document.getElementById("orderForm");
const checkoutTotal = document.getElementById("checkoutTotal");

const orderSuccess = document.getElementById("orderSuccess");
const orderNumber = document.getElementById("orderNumber");
const finishOrder = document.getElementById("finishOrder");

// APPLICATION DATA

let products = [];
let bestSellerProductId = null;
let cart = loadCart();

let activeGroup = "all";
let searchTerm = "";
let currentView = "home";
let discountedOnly = false;

// HELPERS

function formatPrice(price) {
    return "$" + Number(price).toFixed(2);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };

        return entities[char];
    });
}

function getGroup(product) {
    for (const [key, group] of Object.entries(groups)) {
        if (group.categories.includes(product.category)) {
            return key;
        }
    }

    return "other";
}

function getProductImage(product) {
    return product.thumbnail ||
        product.images?.[0] ||
        product.image ||
        "";
}

function getDiscountedPrice(product) {
    return product.price *
        (1 - (product.discountPercentage || 0) / 100);
}

// LOAD CART

function loadCart() {
    try {
        const saved = JSON.parse(
            localStorage.getItem(CART_KEY)
        );

        if (!Array.isArray(saved)) return [];

        return saved.filter(item =>
            Number.isInteger(item.id) &&
            Number.isInteger(item.quantity) &&
            item.quantity > 0 &&
            Number.isFinite(item.price) &&
            typeof item.title === "string" &&
            typeof item.image === "string"
        );

    } catch (error) {
        console.error("Cart loading error:", error);
        return [];
    }
}

function saveCart() {
    localStorage.setItem(
        CART_KEY,
        JSON.stringify(cart)
    );
}

// FETCH PRODUCTS

async function fetchProducts() {
    homeShelves.innerHTML =
        '<div class="loading-state">Loading collections...</div>';

    featuredGrid.innerHTML =
        '<div class="loading-state">Finding featured products...</div>';

    // Load both catalogs independently. If either API is unavailable,
    // the products from the other API will still be displayed.
    const [dummyResult, fakeResult] = await Promise.allSettled([
        fetch(API_URL).then(response => {
            if (!response.ok) throw new Error("DummyJSON request failed");
            return response.json();
        }),
        fetch(FAKE_STORE_API_URL).then(response => {
            if (!response.ok) throw new Error("Fake Store request failed");
            return response.json();
        })
    ]);

    const dummyProducts = dummyResult.status === "fulfilled" &&
        Array.isArray(dummyResult.value?.products)
        ? dummyResult.value.products
        : [];

    const fakeProducts = fakeResult.status === "fulfilled" &&
        Array.isArray(fakeResult.value)
        ? fakeResult.value.map(product => ({
            id: 10000 + Number(product.id),
            title: product.title || "Untitled product",
            description: product.description || "",
            category: String(product.category || "").toLowerCase(),
            price: Number(product.price) || 0,
            image: product.image || "",
            thumbnail: product.image || "",
            images: product.image ? [product.image] : [],
            rating: Number(product.rating?.rate) || 0,
            reviewCount: Number(product.rating?.count) || 0,
            stock: Number(product.rating?.count) || 0,
            discountPercentage: 0
        }))
        : [];

    products = [
        ...dummyProducts.filter(product =>
            Number.isFinite(product.id) &&
            typeof product.title === "string" &&
            Number.isFinite(product.price) &&
            typeof product.category === "string"
        ),
        ...fakeProducts
    ];

    if (!products.length) {
        console.error("Both product APIs failed", dummyResult, fakeResult);
        homeShelves.innerHTML = `
            <div class="loading-state">
                Products could not be loaded.
                Please check your internet and refresh.
            </div>
        `;
        featuredGrid.innerHTML = "";
        return;
    }

    // Highlight the product with the strongest customer-rating volume as the demo best seller.
    const bestSeller = [...products].sort((a, b) => {
        const aCount = Number(a.reviewCount ?? a.rating?.count ?? 0);
        const bCount = Number(b.reviewCount ?? b.rating?.count ?? 0);
        const aRate = Number(a.rating?.rate ?? a.rating ?? 0);
        const bRate = Number(b.rating?.rate ?? b.rating ?? 0);
        return (bCount - aCount) || (bRate - aRate);
    })[0];
    bestSellerProductId = bestSeller?.id ?? null;

    console.info(`CartLane loaded ${dummyProducts.length} DummyJSON and ${fakeProducts.length} Fake Store products.`);
    renderHomepage();
}

// PRODUCT CARD

function createProductCard(product, index = 0) {
    const card = document.createElement("article");

    card.className = "product-card";

    card.style.animationDelay =
        `${Math.min(index % 8, 7) * 60}ms`;

    const title = escapeHTML(product.title);
    const category = escapeHTML(
        product.category.replaceAll("-", " ")
    );

    const image = escapeHTML(getProductImage(product));

    const rating = Number(product.rating?.rate ?? product.rating) || 0;
    const reviewLabel = Number(product.reviewCount) > 0
        ? `(${Number(product.reviewCount)} reviews)`
        : `(${product.stock || 0} in stock)`;

    const discount = Math.round(
        product.discountPercentage || 0
    );

    const price = getDiscountedPrice(product);

    card.innerHTML = `
        <div class="product-image">

            ${discount > 0
                ? `<span class="sale-badge">-${discount}% OFF</span>`
                : ""
            }
            ${product.id === bestSellerProductId ? `<span class="best-seller-badge">★ BEST SELLER</span>` : ""}

            <img
                src="${image}"
                alt="${title}"
                loading="lazy"
                onerror="
                    this.style.display='none';
                    this.parentElement.classList.add('image-failed');
                "
            >

        </div>

        <div class="product-info">

            <span class="product-category">
                ${category}
            </span>

            <h3 class="product-title">${title}</h3>

            <div class="product-rating">
                ★ ${rating.toFixed(1)}
                <span>${reviewLabel}</span>
            </div>

            <div class="product-bottom">

                <div>
                    <span class="product-price">
                        ${formatPrice(price)}
                    </span>

                    ${discount > 0
                        ? `<span class="old-price">
                            ${formatPrice(product.price)}
                           </span>`
                        : ""
                    }
                </div>

                <button
                    class="add-button"
                    data-id="${product.id}"
                >
                    + Add
                </button>

            </div>

        </div>
    `;

    return card;
}

// RENDER PRODUCT GRID

function renderGrid(container, items) {
    container.innerHTML = "";

    items.forEach((product, index) => {
        container.appendChild(
            createProductCard(product, index)
        );
    });
}

// HOMEPAGE

function renderHomepage() {
    currentView = "home";

    allProducts.classList.add("hidden");

    const featured = [...products]
        .sort((a, b) =>
            (b.rating || 0) - (a.rating || 0)
        )
        .slice(0, 8);

    renderGrid(featuredGrid, featured);

    const topSellingGrid = document.getElementById("topSellingGrid");
    if (topSellingGrid) {
        const topSelling = [...products].sort((a, b) => {
            const countA = Number(a.reviewCount ?? a.rating?.count ?? 0);
            const countB = Number(b.reviewCount ?? b.rating?.count ?? 0);
            const rateA = Number(a.rating?.rate ?? a.rating ?? 0);
            const rateB = Number(b.rating?.rate ?? b.rating ?? 0);
            return (countB - countA) || (rateB - rateA);
        }).slice(0, 4);
        renderGrid(topSellingGrid, topSelling);
    }

    homeShelves.innerHTML = "";

    Object.entries(groups).forEach(([key, group]) => {

        const categoryProducts = products.filter(product =>
            group.categories.includes(product.category)
        );

        if (!categoryProducts.length) return;

        const shelf = document.createElement("section");

        shelf.className = "shelf-block";

        const topProducts = categoryProducts.slice(0, 4);

        shelf.innerHTML = `
            <div class="shelf-header">
                <div>
                    <h3>${group.title}</h3>
                    <p>${categoryProducts.length} products to explore</p>
                </div>

                <button
                    type="button"
                    class="view-more"
                    data-view-group="${key}"
                    data-shown="${Math.min(4, categoryProducts.length)}"
                    ${categoryProducts.length <= 4 ? "hidden" : ""}
                >
                    View More (${Math.max(categoryProducts.length - 4, 0)}) ↗
                </button>
            </div>

            <div class="product-grid shelf-grid"></div>
        `;

        renderGrid(
            shelf.querySelector(".shelf-grid"),
            topProducts
        );

        homeShelves.appendChild(shelf);
    });

    if (!homeShelves.children.length) {
        homeShelves.innerHTML =
            '<div class="loading-state">No collections available.</div>';
    }

    // Fill category tiles with matching images from the live product catalog.
    document.querySelectorAll("[data-category-photo]").forEach(image => {
        const groupKey = image.dataset.categoryPhoto;
        const categoryProduct = products.find(product =>
            groups[groupKey]?.categories.includes(product.category) &&
            getProductImage(product)
        );
        if (categoryProduct) image.src = getProductImage(categoryProduct);
    });
}

// SHOW ALL PRODUCTS PAGE

function openListing(group = "all", title = "") {

    currentView = "listing";

    activeGroup = group;
    searchTerm = "";
    discountedOnly = false;

    searchInput.value = "";
    sortSelect.value = "featured";

    document.getElementById("home").scrollIntoView({
        behavior: "smooth"
    });

    allProducts.classList.remove("hidden");

    listingTitle.textContent =
        title || (
            group === "all"
                ? "All Products."
                : groups[group].title + "."
        );

    document.querySelectorAll(".filter-btn").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.group === group
        );
    });

    displayListing();
}

// FILTER PRODUCTS

function displayListing() {

    let filtered = [...products];

    if (activeGroup !== "all") {
        const selectedCategories =
            groups[activeGroup]?.categories || [];

        filtered = filtered.filter(product =>
            selectedCategories.includes(product.category)
        );
    }

    if (searchTerm) {
        filtered = filtered.filter(product =>
            product.title.toLowerCase().includes(searchTerm) ||
            product.category.toLowerCase().includes(searchTerm)
        );
    }

    if (discountedOnly) {
        filtered = filtered.filter(product =>
            (product.discountPercentage || 0) >= 10
        );
    }

    const sort = sortSelect.value;

    if (sort === "low") {
        filtered.sort((a, b) =>
            getDiscountedPrice(a) - getDiscountedPrice(b)
        );
    }

    if (sort === "high") {
        filtered.sort((a, b) =>
            getDiscountedPrice(b) - getDiscountedPrice(a)
        );
    }

    if (sort === "rating") {
        filtered.sort((a, b) =>
            (b.rating || 0) - (a.rating || 0)
        );
    }

    if (sort === "discount") {
        filtered.sort((a, b) =>
            (b.discountPercentage || 0) -
            (a.discountPercentage || 0)
        );
    }

    if (sort === "featured") {
        filtered.sort((a, b) =>
            (b.rating || 0) - (a.rating || 0)
        );
    }

    resultsCount.textContent =
        `Showing ${filtered.length} products`;

    emptyMessage.classList.toggle(
        "hidden",
        filtered.length !== 0
    );

    renderGrid(productGrid, filtered);
}

// HOMEPAGE CATEGORY VIEW MORE
// Add the next products inside the same category shelf without changing
// the page scroll position or navigating back to the header.
homeShelves.addEventListener("click", event => {
    const button = event.target.closest("button[data-view-group]");
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    const groupKey = button.dataset.viewGroup;
    const group = groups[groupKey];
    const shelf = button.closest(".shelf-block");
    const grid = shelf?.querySelector(".shelf-grid");
    if (!group || !shelf || !grid) return;

    const categoryProducts = products.filter(product =>
        group.categories.includes(product.category)
    );
    const shown = Math.min(
        Number(button.dataset.shown || 4),
        categoryProducts.length
    );

    // Collapse the shelf when all products are already visible.
    if (shown >= categoryProducts.length) {
        renderGrid(grid, categoryProducts.slice(0, 4));
        button.dataset.shown = String(Math.min(4, categoryProducts.length));
        button.textContent = `View More (${Math.max(categoryProducts.length - 4, 0)}) ↗`;
        shelf.classList.remove("is-expanded");
        return;
    }

    // Append only the next four products. This keeps the existing products
    // and the user's current scroll position in place.
    const nextCount = Math.min(shown + 4, categoryProducts.length);
    for (let index = shown; index < nextCount; index++) {
        grid.appendChild(createProductCard(categoryProducts[index], index));
    }

    button.dataset.shown = String(nextCount);
    shelf.classList.add("is-expanded");
    button.textContent = nextCount >= categoryProducts.length
        ? "Show Less ↑"
        : `View More (${categoryProducts.length - nextCount} left) ↗`;
});

// CATEGORY SHORTCUTS

document.querySelectorAll(".category-tile").forEach(button => {

    button.addEventListener("click", () => {
        const group = button.dataset.group;

        openListing(group, groups[group].title + ".");
    });
});

// FILTER BUTTONS

filterButtons.addEventListener("click", event => {

    const button = event.target.closest(".filter-btn");

    if (!button) return;

    activeGroup = button.dataset.group;

    discountedOnly = false;

    document.querySelectorAll(".filter-btn").forEach(btn => {
        btn.classList.remove("active");
    });

    button.classList.add("active");

    listingTitle.textContent =
        activeGroup === "all"
            ? "All Products."
            : groups[activeGroup].title + ".";

    displayListing();
});

// SEARCH

searchInput.addEventListener("input", () => {

    searchTerm = searchInput.value
        .trim()
        .toLowerCase();

    displayListing();
});

// SORT

sortSelect.addEventListener("change", displayListing);

// FEATURED VIEW ALL

document.getElementById("viewAllFeatured")
    .addEventListener("click", () => {
        openListing("all", "All Products.");
    });

// OFFERS

document.getElementById("shopOffers")
    .addEventListener("click", () => {

        openListing("all", "Special Offers.");

        discountedOnly = true;

        displayListing();
    });

// BACK HOME

document.getElementById("backHome")
    .addEventListener("click", () => {

        renderHomepage();

        document.getElementById("home")
            .scrollIntoView({ behavior: "smooth" });
    });

// LOGO HOME

document.getElementById("homeLogo")
    .addEventListener("click", event => {
        event.preventDefault();

        renderHomepage();

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    });

// THEME SWITCH

function applyTheme(theme) {

    document.documentElement.dataset.theme = theme;

    themeToggle.textContent =
        theme === "dark" ? "☀" : "☾";

    localStorage.setItem(THEME_KEY, theme);
}

const savedTheme = localStorage.getItem(THEME_KEY);

applyTheme(savedTheme || "light");

themeToggle.addEventListener("click", () => {

    const currentTheme =
        document.documentElement.dataset.theme;

    applyTheme(
        currentTheme === "dark" ? "light" : "dark"
    );
});

// CART

function addToCart(productId) {

    const product = products.find(item =>
        item.id === productId
    );

    if (!product) return;

    const existing = cart.find(item =>
        item.id === productId
    );

    if (existing) {
        existing.quantity++;
    } else {
        cart.push({
            id: product.id,
            title: product.title,
            price: getDiscountedPrice(product),
            image: getProductImage(product),
            quantity: 1
        });
    }

    updateCart();
}

// ADD TO CART EVENT

document.addEventListener("click", event => {

    const button = event.target.closest(".add-button");

    if (!button) return;

    const id = Number(button.dataset.id);

    addToCart(id);

    const original = button.textContent;

    button.textContent = "Added ✓";

    button.disabled = true;

    setTimeout(() => {
        button.textContent = original;
        button.disabled = false;
    }, 900);
});

// REMOVE ITEM

function removeFromCart(id) {

    cart = cart.filter(item => item.id !== id);

    updateCart();
}

// QUANTITY

function updateQuantity(id, change) {

    const item = cart.find(product => product.id === id);

    if (!item) return;

    item.quantity += change;

    if (item.quantity <= 0) {
        removeFromCart(id);
        return;
    }

    updateCart();
}

// CART ITEM BUTTONS

cartItems.addEventListener("click", event => {

    const button = event.target.closest("[data-action]");

    if (!button) return;

    const id = Number(button.dataset.id);

    const action = button.dataset.action;

    if (action === "increase") {
        updateQuantity(id, 1);
    }

    if (action === "decrease") {
        updateQuantity(id, -1);
    }

    if (action === "remove") {
        removeFromCart(id);
    }
});

// CART TOTALS

function calculateTotals() {

    const subtotal = cart.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
    );

    const tax = subtotal * 0.08;

    const shipping =
        subtotal === 0 || subtotal >= 100 ? 0 : 10;

    return {
        subtotal,
        tax,
        shipping,
        total: subtotal + tax + shipping
    };
}

// UPDATE CART

function updateCart() {

    const quantity = cart.reduce(
        (sum, item) => sum + item.quantity,
        0
    );

    cartCount.textContent = quantity;
    drawerCount.textContent = `(${quantity})`;

    cartItems.innerHTML = "";

    if (!cart.length) {

        cartItems.innerHTML = `
            <div class="empty-cart">
                <div class="empty-cart-icon">♡</div>
                <h3>Your bag is waiting.</h3>
                <p>Discover something beautiful to add.</p>
            </div>
        `;

        cartSummary.classList.add("hidden");

    } else {

        cartSummary.classList.remove("hidden");

        cart.forEach(item => {

            const element = document.createElement("div");

            element.className = "cart-item";

            element.innerHTML = `
                <img
                    src="${escapeHTML(item.image)}"
                    alt="${escapeHTML(item.title)}"
                    onerror="this.style.display='none'"
                >

                <div>
                    <h4>${escapeHTML(item.title)}</h4>

                    <p class="cart-item-price">
                        ${formatPrice(item.price)}
                    </p>

                    <div class="quantity-controls">

                        <button
                            data-action="decrease"
                            data-id="${item.id}"
                        >−</button>

                        <span>${item.quantity}</span>

                        <button
                            data-action="increase"
                            data-id="${item.id}"
                        >+</button>

                        <button
                            class="remove-item"
                            data-action="remove"
                            data-id="${item.id}"
                        >×</button>

                    </div>
                </div>
            `;

            cartItems.appendChild(element);
        });
    }

    const totals = calculateTotals();

    subtotalElement.textContent =
        formatPrice(totals.subtotal);

    taxElement.textContent =
        formatPrice(totals.tax);

    shippingElement.textContent =
        totals.shipping === 0 && totals.subtotal > 0
            ? "FREE"
            : formatPrice(totals.shipping);

    totalElement.textContent =
        formatPrice(totals.total);

    if (totals.subtotal === 0) {
        shippingNote.textContent =
            "Free shipping on orders over $100.";
    } else if (totals.subtotal >= 100) {
        shippingNote.textContent =
            "Congratulations! Your shipping is free.";
    } else {
        shippingNote.textContent =
            `Add ${formatPrice(100 - totals.subtotal)} more for free shipping.`;
    }

    saveCart();
}

// OPEN / CLOSE CART

function openCart() {
    cartDrawer.classList.add("open");
    cartOverlay.classList.add("show");

    document.body.style.overflow = "hidden";
}

function closeCart() {
    cartDrawer.classList.remove("open");
    cartOverlay.classList.remove("show");

    document.body.style.overflow = "";
}

openCartButton.addEventListener("click", openCart);
closeCartButton.addEventListener("click", closeCart);
cartOverlay.addEventListener("click", closeCart);

// CHECKOUT


function renderCheckoutReview() {
    const review = document.getElementById("checkoutReview");
    if (!review) return;
    review.innerHTML = cart.map(item => `
        <div class="checkout-review-row">
            <span>${escapeHTML(item.title)} × ${item.quantity}</span>
            <strong>${formatPrice(item.price * item.quantity)}</strong>
        </div>
    `).join("");
}

function updateCheckoutTotal() {
    const totals = calculateTotals();
    const delivery = document.getElementById("deliveryChoice")?.value === "express" ? 5 : 0;
    checkoutTotal.textContent = formatPrice(totals.total + delivery);
}

document.getElementById("deliveryChoice")?.addEventListener("change", updateCheckoutTotal);

const paymentChoice = document.getElementById("paymentChoice");
const cardGatewayNotice = document.getElementById("cardGatewayNotice");
const placeOrderButton = document.getElementById("placeOrderButton");
paymentChoice?.addEventListener("change", () => {
    const cardSelected = paymentChoice.value === "card";
    cardGatewayNotice?.classList.toggle("hidden", !cardSelected);
    if (placeOrderButton) {
        placeOrderButton.disabled = cardSelected;
        placeOrderButton.textContent = cardSelected ? "Card payment unavailable" : "Place my order ↗";
    }
});

checkoutButton.addEventListener("click", () => {

    if (!cart.length) return;

    // Browsing and adding products is public. Sign in is required only at checkout.
    const activeCustomer = JSON.parse(localStorage.getItem("cartlane-current-user") || "null");
    if (!activeCustomer) {
        window.cartlaneOpenCheckoutAfterLogin?.();
        return;
    }

    const totals = calculateTotals();

    renderCheckoutReview();
    updateCheckoutTotal();

    checkoutForm.classList.remove("hidden");
    orderSuccess.classList.add("hidden");

    checkoutModal.classList.remove("hidden");
});

closeModal.addEventListener("click", () => {
    checkoutModal.classList.add("hidden");
});

checkoutModal.addEventListener("click", event => {

    if (event.target === checkoutModal) {
        checkoutModal.classList.add("hidden");
    }
});

// PLACE ORDER

orderForm.addEventListener("submit", event => {

    event.preventDefault();

    if (!cart.length) return;
    const activeCustomer = JSON.parse(localStorage.getItem("cartlane-current-user") || "null");
    if (!activeCustomer) { document.getElementById("accountModal")?.classList.remove("hidden"); return; }

    // Never confirm a card order unless a real payment provider has completed payment.
    if (paymentChoice?.value === "card") {
        cardGatewayNotice?.classList.remove("hidden");
        return;
    }

    const orderId = "CL-" +
        Date.now().toString().slice(-8);

    const delivery = document.getElementById("deliveryChoice")?.value === "express" ? "Express delivery" : "Standard delivery";
    const payment = "Cash on delivery";
    orderNumber.textContent =
        `Order ID: ${orderId} · ${delivery} · ${payment}`;

    checkoutForm.classList.add("hidden");
    orderSuccess.classList.remove("hidden");

    // Save the order locally so the customer and demo admin can review it.
    const totals = calculateTotals();
    const deliveryFee = delivery === "Express delivery" ? 5 : 0;
    const orderRecord = {
        id: orderId,
        createdAt: new Date().toISOString(),
        customer: document.getElementById("customerName").value.trim(),
        email: activeCustomer.email,
        phone: document.getElementById("customerPhone").value.trim(),
        address: document.getElementById("customerAddress").value.trim(),
        delivery, payment,
        items: cart.map(item => ({ ...item })),
        subtotal: Number(totals.subtotal || 0),
        tax: Number(totals.tax || 0),
        shipping: Number((totals.shipping || 0) + deliveryFee),
        total: Number((totals.total || 0) + deliveryFee),
        status: "Received"
    };
    const savedOrders = JSON.parse(localStorage.getItem("cartlane-orders") || "[]");
    savedOrders.unshift(orderRecord);
    localStorage.setItem("cartlane-orders", JSON.stringify(savedOrders));
    window.cartlaneLastOrder = orderRecord;

    // Demo checkout only. No real payment is processed.

    cart = [];

    updateCart();

    orderForm.reset();
    cardGatewayNotice?.classList.add("hidden");
    if (placeOrderButton) {
        placeOrderButton.disabled = false;
        placeOrderButton.textContent = "Place my order ↗";
    }
});

// FINISH ORDER

finishOrder.addEventListener("click", () => {

    checkoutModal.classList.add("hidden");

    closeCart();

    checkoutForm.classList.remove("hidden");
    orderSuccess.classList.add("hidden");

});

// NEWSLETTER DEMO

document.getElementById("newsletterForm")
    .addEventListener("submit", event => {

        event.preventDefault();

        document.getElementById("newsletterMessage")
            .textContent =
            "Thank you! Your demo subscription was successful.";

        event.target.reset();
    });

// INITIALIZE

function initializeApp() {

    updateCart();

    fetchProducts();

}

initializeApp();


// CUSTOMER AUTH, ORDER HISTORY, ADMIN DASHBOARD & PRINTABLE INVOICES
(() => {
  const $ = id => document.getElementById(id);
  const getOrders = () => { try { return JSON.parse(localStorage.getItem("cartlane-orders") || "[]"); } catch { return []; } };
  const getUsers = () => { try { return JSON.parse(localStorage.getItem("cartlane-users") || "[]"); } catch { return []; } };
  const currentUser = () => { try { return JSON.parse(localStorage.getItem("cartlane-current-user") || "null"); } catch { return null; } };
  const money = value => "$" + Number(value || 0).toFixed(2);
  const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const invoice = order => {
    const rows = (order.items || []).map(item => `<tr><td>${safe(item.title || item.name || "Product")}</td><td>${Number(item.quantity || 1)}</td><td>${money(item.price)}</td><td>${money(Number(item.price || 0) * Number(item.quantity || 1))}</td></tr>`).join("");
    const w = window.open("", "_blank", "width=820,height=900");
    if (!w) { alert("Please allow pop-ups to print the invoice."); return; }
    w.document.write(`<!doctype html><html><head><title>Invoice ${safe(order.id)}</title><style>body{font:15px Arial,sans-serif;color:#30231e;max-width:760px;margin:40px auto;padding:20px}h1{font-size:32px}small{color:#76675e}.meta{display:flex;justify-content:space-between;margin:30px 0}table{width:100%;border-collapse:collapse;margin:25px 0}th,td{text-align:left;padding:12px;border-bottom:1px solid #ddd}th{background:#f4eee8}.total{text-align:right;font-size:20px;font-weight:bold}.foot{margin-top:45px;color:#76675e}</style></head><body><h1>CartLane<span style="color:#b88755">.</span></h1><small>INVOICE</small><div class="meta"><div><b>Invoice:</b> ${safe(order.id)}<br><b>Date:</b> ${new Date(order.createdAt).toLocaleString()}</div><div><b>Bill to:</b><br>${safe(order.customer)}<br>${safe(order.email)}<br>${safe(order.phone || "")}<br>${safe(order.address)}</div></div><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table><p>Subtotal: ${money(order.subtotal)}</p><p>Tax: ${money(order.tax)}</p><p>Shipping: ${money(order.shipping)}</p><p class="total">Grand total: ${money(order.total)}</p><p>Payment: ${safe(order.payment)} · Status: ${safe(order.status)}</p><div class="foot">Thank you for shopping with CartLane.</div><script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };
  const accountModal = $("accountModal"), adminModal = $("adminModal");
  let checkoutWaitingForLogin = false;
  function showAccount(){ accountModal?.classList.remove("hidden"); }
  function openCheckout(){
    if (typeof renderCheckoutReview === "function") renderCheckoutReview();
    if (typeof updateCheckoutTotal === "function") updateCheckoutTotal();
    $("checkoutForm")?.classList.remove("hidden");
    $("orderSuccess")?.classList.add("hidden");
    $("checkoutModal")?.classList.remove("hidden");
  }
  window.cartlaneOpenCheckoutAfterLogin = () => { checkoutWaitingForLogin = true; refreshCustomerView(); showAccount(); };
  function finishCustomerAuth(user){
    localStorage.setItem("cartlane-current-user",JSON.stringify({name:user.name,email:user.email,phone:user.phone||""}));
    $("customerName").value=user.name; $("customerEmail").value=user.email; $("customerPhone").value=user.phone||"";
    refreshCustomerView(); accountModal?.classList.add("hidden");
    if(checkoutWaitingForLogin){ checkoutWaitingForLogin=false; openCheckout(); }
  }
  function refreshCustomerView(){
    const user=currentUser();
    $("authForms").classList.toggle("hidden",!!user); $("signedInView").classList.toggle("hidden",!user);
    if(!user) return;
    $("accountTitle").textContent=`Hello, ${user.name.split(" ")[0]}.`;
    $("accountIntro").textContent="Your CartLane account and order history.";
    $("signedInGreeting").textContent=`Signed in as ${user.email}`;
    const orders=getOrders().filter(o=>o.email===user.email);
    $("customerOrders").innerHTML=`<h3>Your order history</h3>`+(orders.length?orders.map(o=>`<article class="history-card"><div><b>${safe(o.id)}</b><small>${new Date(o.createdAt).toLocaleString()}</small></div><p>${(o.items||[]).map(i=>`${safe(i.title||i.name)} × ${i.quantity||1}`).join(", ")}</p><strong>${money(o.total)}</strong><span class="status-pill">${safe(o.status)}</span><button class="small-action" data-invoice="${safe(o.id)}">View / print invoice</button></article>`).join(""):`<p class="empty-orders">You have not placed an order yet.</p>`);
  }
  $("openAccount")?.addEventListener("click",()=>{checkoutWaitingForLogin=false;refreshCustomerView();showAccount();});
  $("closeAccount")?.addEventListener("click",()=>{accountModal.classList.add("hidden");checkoutWaitingForLogin=false;});
  accountModal?.addEventListener("click",e=>{if(e.target===accountModal){accountModal.classList.add("hidden");checkoutWaitingForLogin=false;}});
  $("showRegister")?.addEventListener("click",()=>{$("customerLoginForm").classList.add("hidden");$("customerRegisterForm").classList.remove("hidden");$("authError").textContent="";$("accountTitle").textContent="Create your account.";});
  $("showLogin")?.addEventListener("click",()=>{$("customerRegisterForm").classList.add("hidden");$("customerLoginForm").classList.remove("hidden");$("authError").textContent="";$("accountTitle").textContent="Welcome back.";});
  $("customerRegisterForm")?.addEventListener("submit",e=>{
    e.preventDefault(); const name=$("registerName").value.trim(),email=$("registerEmail").value.trim().toLowerCase(),password=$("registerPassword").value,phone=$("registerPhone").value.trim();
    const users=getUsers(); if(users.some(u=>u.email===email)){$("authError").textContent="An account with this email already exists. Please sign in.";return;}
    const user={name,email,password,phone}; users.push(user); localStorage.setItem("cartlane-users",JSON.stringify(users)); finishCustomerAuth(user);
  });
  $("customerLoginForm")?.addEventListener("submit",e=>{
    e.preventDefault(); const email=$("loginEmail").value.trim().toLowerCase(),password=$("loginPassword").value,user=getUsers().find(u=>u.email===email&&u.password===password);
    if(!user){$("authError").textContent="Email or password is incorrect.";return;} finishCustomerAuth(user);
  });
  $("customerLogout")?.addEventListener("click",()=>{localStorage.removeItem("cartlane-current-user");refreshCustomerView();$("accountTitle").textContent="Welcome to CartLane.";$("accountIntro").textContent="Sign in when you are ready to check out and manage your orders.";});
  $("customerOrders")?.addEventListener("click",e=>{const id=e.target.dataset.invoice;if(id){const o=getOrders().find(x=>x.id===id);if(o)invoice(o);}});

  // Separate admin page: open admin.html. Credentials are intentionally simple for this local demo only.
  const ADMIN_USERS=["admin@cartlane.com","admin"], ADMIN_PASS="admin123";
  const openAdmin=()=>{adminModal?.classList.remove("hidden");$("adminLoginView")?.classList.remove("hidden");$("adminDashboard")?.classList.add("hidden");$("adminLoginError").textContent="";};
  if(new URLSearchParams(location.search).get("admin")==="1")openAdmin();
  $("closeAdmin")?.addEventListener("click",()=>adminModal.classList.add("hidden"));
  adminModal?.addEventListener("click",e=>{if(e.target===adminModal)adminModal.classList.add("hidden");});
  $("adminLoginForm")?.addEventListener("submit",e=>{
    e.preventDefault();
    const enteredUser=$("adminUser").value.trim().toLowerCase();
    const enteredPass=$("adminPass").value.trim();
    if(ADMIN_USERS.includes(enteredUser) && enteredPass===ADMIN_PASS){
      $("adminLoginError").textContent="";
      $("adminLoginView").classList.add("hidden");
      $("adminDashboard").classList.remove("hidden");
      renderAdmin();
    } else {
      $("adminLoginError").textContent="Incorrect admin email or password. Use admin@cartlane.com and the demo password.";
    }
  });
  $("adminLogout")?.addEventListener("click",()=>{$("adminDashboard").classList.add("hidden");$("adminLoginView").classList.remove("hidden");$("adminPass").value="";});
  function renderAdmin(){
    const all=getOrders(),total=all.reduce((s,o)=>s+Number(o.total||0),0);
    $("adminStats").innerHTML=`<div><small>Total orders</small><b>${all.length}</b></div><div><small>Total sales</small><b>${money(total)}</b></div><div><small>Customers</small><b>${new Set(all.map(o=>o.email)).size}</b></div>`;
    const q=($("adminSearch").value||"").toLowerCase(),status=$("adminStatusFilter").value;
    const filtered=all.filter(o=>(status==="all"||o.status===status)&&[o.id,o.customer,o.email,o.phone,o.address].join(" ").toLowerCase().includes(q));
    $("adminOrders").innerHTML=filtered.length?filtered.map(o=>`<article class="admin-order"><div class="admin-order-top"><div><b>${safe(o.id)}</b><small>${new Date(o.createdAt).toLocaleString()}</small></div><strong>${money(o.total)}</strong></div><p><b>Customer:</b> ${safe(o.customer)}</p><p><b>Email:</b> <a href="mailto:${safe(o.email)}">${safe(o.email)}</a></p><p><b>Phone:</b> ${safe(o.phone||"Not provided")}</p><p><b>Delivery address:</b> ${safe(o.address)}</p><p><b>Delivery:</b> ${safe(o.delivery)} · <b>Payment:</b> ${safe(o.payment)}</p><p><b>Items:</b> ${(o.items||[]).map(i=>`${safe(i.title||i.name)} × ${i.quantity||1}`).join(", ")}</p><div class="admin-order-actions"><label>Status <select data-status="${safe(o.id)}">${["Received","Processing","Shipped","Delivered","Cancelled"].map(s=>`<option ${o.status===s?"selected":""}>${s}</option>`).join("")}</select></label><button class="small-action" data-admin-invoice="${safe(o.id)}">Print invoice</button></div></article>`).join(""):`<p class="empty-orders">No orders found on this browser.</p>`;
  }
  $("adminSearch")?.addEventListener("input",renderAdmin); $("adminStatusFilter")?.addEventListener("change",renderAdmin);
  $("adminOrders")?.addEventListener("change",e=>{const id=e.target.dataset.status;if(!id)return;const orders=getOrders(),o=orders.find(x=>x.id===id);if(o){o.status=e.target.value;localStorage.setItem("cartlane-orders",JSON.stringify(orders));renderAdmin();}});
  $("adminOrders")?.addEventListener("click",e=>{const id=e.target.dataset.adminInvoice;if(id){const o=getOrders().find(x=>x.id===id);if(o)invoice(o);}});
  // No forced login on page load: visitors can browse the storefront freely.
})();
