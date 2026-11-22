// Some browser extensions annotate server-rendered elements before React hydrates.
const extensionAttribute = "bis_skin_checked";

for (const element of document.querySelectorAll(`[${extensionAttribute}]`)) {
  element.removeAttribute(extensionAttribute);
}

// Also handle late annotations on streamed markup. Leave other attributes observable by React.
new MutationObserver((mutations) => {
  for (const { target } of mutations) {
    if (target instanceof Element && target.hasAttribute(extensionAttribute)) {
      target.removeAttribute(extensionAttribute);
    }
  }
}).observe(document, {
  subtree: true,
  attributeFilter: [extensionAttribute],
});
