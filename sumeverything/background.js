browser.contextMenus.create({
  id: "sum-selection",
  title: "Sum Highlighted Numbers",
  contexts: ["selection"]
});

browser.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "sum-selection") {
    // 1. Execute script to get the numbers
    const results = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: calculateSumFromPage
    });

    // 2. Process the result
    const result = results[0].result;
    
    if (result && result.count > 0) {
      // 3. Save to History
      addToHistory(result);
    }
  }
});

// This function runs inside the web page
function calculateSumFromPage() {
  const selection = window.getSelection().toString();
  // Regex: matches integers and decimals
  const numbers = selection.match(/-?\d+(\.\d+)?/g);

  if (!numbers) {
    alert("No numbers found.");
    return null;
  }

  const total = numbers
    .map(num => parseFloat(num))
    .reduce((acc, curr) => acc + curr, 0);

  // Show immediate feedback to user
  alert(`Sum: ${total.toLocaleString()}\n(Saved to History)`);

  return {
    date: new Date().toLocaleTimeString(),
    total: total,
    count: numbers.length,
    snippet: selection.substring(0, 20) + (selection.length > 20 ? "..." : "")
  };
}

// This function runs in the background to save data
async function addToHistory(newItem) {
  const data = await browser.storage.local.get("history");
  const currentHistory = data.history || [];
  
  // Add new item to the top of the list
  currentHistory.unshift(newItem);
  
  // Limit history to last 50 items to keep it clean
  if (currentHistory.length > 50) currentHistory.pop();

  await browser.storage.local.set({ history: currentHistory });
}