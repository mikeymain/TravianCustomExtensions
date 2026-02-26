const list = document.getElementById("history-list");
const clearBtn = document.getElementById("clear-btn");
const emptyMsg = document.getElementById("empty-msg");

// Load history when popup opens
browser.storage.local.get("history").then(data => {
  const history = data.history || [];
  renderList(history);
});

// Clear history button logic
clearBtn.addEventListener("click", () => {
  browser.storage.local.set({ history: [] }).then(() => {
    renderList([]);
  });
});

function renderList(history) {
  list.innerHTML = ""; // Clear current view
  
  if (history.length === 0) {
    emptyMsg.style.display = "block";
    clearBtn.style.display = "none";
    return;
  }

  emptyMsg.style.display = "none";
  clearBtn.style.display = "block";

  history.forEach(item => {
    const li = document.createElement("li");
    li.className = "history-item";
    li.innerHTML = `
      <div class="total">${item.total.toLocaleString()}</div>
      <div class="meta">
        ${item.count} numbers found<br>
        Time: ${item.date}
      </div>
    `;
    list.appendChild(li);
  });
}