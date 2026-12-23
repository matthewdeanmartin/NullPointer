const form = document.querySelector("form");
const results = document.querySelector("#matches");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  results.textContent = "Searching…";
  try {
    const pages = await (await fetch(form.dataset.index)).json();
    const term = form.elements.q.value.trim().toLowerCase();
    const hits = pages.filter((page) =>
      [page.title, page.body, ...page.answers, ...page.tags]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
    results.textContent = hits.length + " results";
    for (const page of hits) {
      const link = document.createElement("a");
      link.href = page.url;
      link.textContent = page.title;
      results.append(document.createElement("br"), link);
    }
  } catch {
    results.textContent = "Search unavailable";
  }
});
