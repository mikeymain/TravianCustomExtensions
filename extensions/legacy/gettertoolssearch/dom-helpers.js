// dom-helpers.js - Reusable DOM utilities

import { STYLES } from "./constants.js";

/**
 * Creates a styled input element
 */
export function createStyledInput({ type = "text", id, placeholder, value = "", size, width }) {
  const input = document.createElement("input");
  input.type = type;
  if (id) input.id = id;
  if (placeholder) input.placeholder = placeholder;
  if (value) input.value = value;
  if (size) input.size = size;

  Object.assign(input.style, STYLES.INPUT_BASE);
  if (width) input.style.width = width;

  return input;
}

/**
 * Creates a checkbox with label
 */
export function createCheckbox(labelText, defaultChecked = true) {
  const label = document.createElement("label");
  label.style.display = "flex";
  label.style.alignItems = "center";
  label.style.gap = "5px";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = defaultChecked;

  label.appendChild(checkbox);
  label.appendChild(document.createTextNode(labelText));

  return { label, checkbox };
}

/**
 * Creates a button element
 */
export function createButton({ text, onClick, primary = true }) {
  const button = document.createElement("button");
  button.innerText = text;
  button.type = "button";

  Object.assign(button.style, {
    flex: "1",
    padding: "10px",
    backgroundColor: primary ? "#2e86de" : "#dc2626",
    color: "white",
    border: "none",
    borderRadius: "4px",
    fontWeight: "bold",
    cursor: "pointer",
  });

  if (onClick) button.onclick = onClick;

  return button;
}

/**
 * Finds a table row by its label text
 */
export function findRowByLabel(rows, labelText) {
  for (const row of rows) {
    const td = row.querySelector("td");
    if (td?.innerText.trim().toLowerCase().includes(labelText.toLowerCase())) {
      return row;
    }
  }
  return null;
}

/**
 * Safely gets an element by ID
 */
export function getElement(id) {
  return document.getElementById(id);
}

/**
 * Dispatches synthetic events to trigger native validation
 */
export function dispatchNativeEvents(element) {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Adds random variance to a delay value
 */
export function addRandomVariance(baseMs, { min = 0.7, max = 0.8 } = {}) {
  return Math.round(baseMs * (min + Math.random() * (max - min)));
}
