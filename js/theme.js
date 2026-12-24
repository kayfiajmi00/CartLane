/* Runs before first paint, so the page never flashes the wrong theme. */
(function () {
    let theme = null;
    try {
        theme = localStorage.getItem("cartlane-theme");
    } catch { /* Storage is blocked. Follow the system setting. */ }

    if (theme !== "dark" && theme !== "light") {
        theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    document.documentElement.dataset.theme = theme;
})();
