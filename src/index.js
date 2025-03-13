// Assay prototype entry point (browser-based checks).
const arg = process.argv[2];
if (arg === "--version") {
  console.log("Assay 0.1.0-proto");
} else {
  console.log("Assay: prototype ready");
}
