// Finds the <style> elements Travian Dark Mod injects. The content script
// tracks them by reference and gives them no id, so tests match on content.

const styles = doc => [...doc.querySelectorAll('style')];

const themeStyle = doc => styles(doc).find(s => s.textContent.includes('--nm-hue-purple:')) ?? null;

const buttonStyle = doc => styles(doc).find(s => s.textContent.includes('.buttonFramed.round.green:before')) ?? null;

// The runtime-variables <style> (button color, gpack asset URL), or null.
const varsStyle = doc => styles(doc).find(s => s.textContent.startsWith(':root {')) ?? null;

// Value of a custom property in the runtime-variables <style>, or '' when unset.
function runtimeVar(doc, name) {
  const text = varsStyle(doc)?.textContent ?? '';
  return text.match(new RegExp(`${name}: ([^;]+);`))?.[1] ?? '';
}

const buttonColor = doc => runtimeVar(doc, '--nm-btn-purple');
const iconButtonImg = doc => runtimeVar(doc, '--nm-icon-btn-img');

module.exports = { themeStyle, buttonStyle, varsStyle, buttonColor, iconButtonImg };
