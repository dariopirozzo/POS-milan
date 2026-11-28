// Xprinter XP-58IIH: 58 mm nominal roll, 48 mm print head.
export const THERMAL_PAPER_WIDTH_MM = 58;
export const THERMAL_CONTENT_WIDTH_MM = 46;
export const THERMAL_MARGIN_MM = (THERMAL_PAPER_WIDTH_MM - THERMAL_CONTENT_WIDTH_MM) / 2;

// CSS needs both dimensions for a custom page. Measure the wrapped ticket at its fixed roll width.
export const thermalPageSizingScript = `<script>
  const ticket = document.querySelector("main");
  const pageStyle = document.createElement("style");
  document.head.append(pageStyle);
  function sizeThermalPage() {
    const height = Math.ceil(ticket.getBoundingClientRect().height * 25.4 / 96) + 1;
    pageStyle.textContent = "@page { size: ${THERMAL_PAPER_WIDTH_MM}mm " + height + "mm; margin: 0; }";
  }
  sizeThermalPage();
  window.addEventListener("load", sizeThermalPage);
  window.addEventListener("beforeprint", sizeThermalPage);
</script>`;
