// Finds the <style> elements Travian Dark Mod injects. The content script
// tracks them by reference and gives them no id, so tests match on content.

const styles = doc => [...doc.querySelectorAll('style')];

const themeStyle = doc => styles(doc).find(s => s.textContent.includes('--nm-hue-purple:')) ?? null;

const buttonStyle = doc => styles(doc).find(s => s.textContent.includes('.buttonFramed.round.green:before')) ?? null;

// Value of --nm-btn-purple in the runtime-variables <style>, or '' when unset.
function buttonColor(doc) {
  for (const s of styles(doc)) {
    const m = s.textContent.match(/^:root \{.*--nm-btn-purple: ([^;]+);/);
    if (m) return m[1];
  }
  return '';
}

module.exports = { themeStyle, buttonStyle, buttonColor };
