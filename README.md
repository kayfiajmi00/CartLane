# CartLane

CartLane is a storefront demo built with plain HTML, CSS and JavaScript. It has no build step and no runtime dependencies. Product data comes from two public APIs: [DummyJSON](https://dummyjson.com) and [Fake Store API](https://fakestoreapi.com).

## Key features

- **Catalogue:** 10 categories, search, price and stock filters, five sort orders, and a page for each product.
- **Shareable links:** Filters, searches and products have their own URL. The browser back button returns to the same scroll position.
- **Bag:** Quantities are limited to the stock. Stored prices are updated when the catalogue loads.
- **Saved items:** A list that stays in the browser.
- **Checkout:** Standard or express delivery, 8% tax, and 15% off the first order of each account.
- **Account:** Registration, sign-in, order history, buy again, and printable invoices.
- **Display:** Light and dark themes, layouts for phone and desktop, and keyboard support.

## Run it

Serve the folder with any static server, then open `http://localhost:8000`:

```
python -m http.server 8000
```

The VS Code Live Server extension also works.

## Test it

The tests use the Node.js test runner. You need Node.js 20 or later.

```
npm test
```

GitHub Actions runs the same tests on every pull request.

## Project structure

| File | Contents |
| --- | --- |
| `index.html` | Page markup, dialogs and icons |
| `style.css` | Design tokens and styles |
| `js/core.js` | Product mapping, filters, prices and routes. No DOM access |
| `js/store.js` | Bag, saved items, accounts and orders |
| `js/app.js` | Rendering, navigation and events |
| `js/theme.js` | Sets the theme before the first paint |
| `tests/` | Tests for `core.js` and `store.js` |

To change the tax, shipping or discount rates, edit the constants at the top of `js/core.js`. The rates are also written out in `index.html`, in the help section and the announcement bar.

## Limits

This is a front-end demo, not a production shop.

- Accounts, orders and the bag are stored in `localStorage`. They are not shared between browsers or devices.
- Passwords are hashed with PBKDF2 and a random salt. This does not replace server-side authentication, because anyone with access to the browser can read or change the stored data.
- No payment is taken and no order is shipped.
- `support@cartlane.com` is a placeholder address.

Connect a backend before you use real customer data.
