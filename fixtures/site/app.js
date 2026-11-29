const button = document.getElementById("counter");
const count = document.getElementById("count");

if (button && count) {
  button.addEventListener("click", () => {
    count.textContent = String(Number(count.textContent ?? "0") + 1);
  });
}

document.documentElement.dataset.assayFixtureReady = "true";
