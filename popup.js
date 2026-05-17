/*
 * SafeChat Shield — Popup Script
 *
 * Manages the extension popup UI: displays statistics, lists
 * detected toxic messages, handles settings (toggle, threshold),
 * and communicates with the background service worker.
 */

"use strict";

// ================================================================
// DOM REFERENCES
// ================================================================

const dom = {
    statScanned:     document.getElementById("statScanned"),
    statToxic:       document.getElementById("statToxic"),
    statRate:        document.getElementById("statRate"),
    toggleBtn:       document.getElementById("toggleBtn"),
    clearBtn:        document.getElementById("clearBtn"),
    rescanBtn:       document.getElementById("rescanBtn"),
    thresholdSlider: document.getElementById("thresholdSlider"),
    thresholdValue:  document.getElementById("thresholdValue"),
    messagesList:    document.getElementById("messagesList"),
    msgCount:        document.getElementById("msgCount"),
    emptyState:      document.getElementById("emptyState"),
    engineBadge:     document.getElementById("engineBadge"),
    wasmIndicator:   document.getElementById("wasmIndicator"),
    wasmDot:         document.getElementById("wasmDot"),
    wasmLabel:       document.getElementById("wasmLabel"),
    // ADDED: References for new toggle buttons
    censorBtn:       document.getElementById("censorBtn"),
    uncensorBtn:     document.getElementById("uncensorBtn"),
};

// ================================================================
// ANIMATED NUMBER COUNTER
// ================================================================

function animateValue(element, end, suffix = "", duration = 500) {
    const start = parseInt(element.textContent) || 0;
    if (start === end) {
        element.textContent = end.toLocaleString() + suffix;
        return;
    }

    const range = end - start;
    const startTime = performance.now();

    function step(timestamp) {
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / duration, 1);
        // Ease-out cubic
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(start + range * eased);
        element.textContent = current.toLocaleString() + suffix;
        if (progress < 1) requestAnimationFrame(step);
    }

    requestAnimationFrame(step);
}

// ================================================================
// TOAST NOTIFICATION
// ================================================================

function showToast(message, type = "info") {
    // Remove existing toast
    const existing = document.querySelector(".scs-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.className = `scs-toast scs-toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    // Trigger enter animation
    requestAnimationFrame(() => toast.classList.add("visible"));

    setTimeout(() => {
        toast.classList.remove("visible");
        setTimeout(() => toast.remove(), 300);
    }, 2200);
}

// ================================================================
// RENDER STATS
// ================================================================

function renderStats(data) {
    const scanned = data.totalScanned || 0;
    const toxic = data.totalToxic || 0;
    const rate = scanned > 0 ? Math.round((toxic / scanned) * 100) : 0;

    animateValue(dom.statScanned, scanned);
    animateValue(dom.statToxic, toxic);
    animateValue(dom.statRate, rate, "%");
}

// ================================================================
// RENDER MESSAGES LIST
// ================================================================

function renderMessages(messages) {
    // Clear existing message cards (keep empty state)
    const existingCards = dom.messagesList.querySelectorAll(".message-card");
    existingCards.forEach((c) => c.remove());

    if (!messages || messages.length === 0) {
        dom.emptyState.style.display = "";
        dom.msgCount.textContent = "0";
        return;
    }

    dom.emptyState.style.display = "none";
    dom.msgCount.textContent = messages.length;

    messages.forEach((msg, index) => {
        const card = document.createElement("div");
        card.className = "message-card";
        card.style.animationDelay = `${index * 40}ms`;

        // Score bar color based on severity
        const scoreColor =
            msg.score >= 80 ? "#ff3b5c" :
            msg.score >= 40 ? "#ff8c42" :
            "#ffb347";

        // Format relative time
        const ago = formatTimeAgo(msg.timestamp);

        // Keyword tags
        const keywords = (msg.keywords || []).slice(0, 5);
        const tagsHtml = keywords
            .map((kw) => `<span class="tag">${escapeHtml(kw)}</span>`)
            .join("");

        // Domain badge
        const domain = msg.domain || "unknown";

        card.innerHTML = `
            <div class="card-header">
                <div class="card-score" style="color:${scoreColor}">
                    <span class="score-num">${msg.score}%</span>
                    <div class="score-bar">
                        <div class="score-fill" style="width:${msg.score}%;background:${scoreColor}"></div>
                    </div>
                </div>
                <span class="card-time">${ago}</span>
            </div>
            <p class="card-text">${escapeHtml(msg.text)}</p>
            <div class="card-footer">
                <div class="card-tags">${tagsHtml}</div>
                <span class="card-domain">${escapeHtml(domain)}</span>
            </div>
        `;

        dom.messagesList.appendChild(card);
    });
}

function formatTimeAgo(timestamp) {
    if (!timestamp) return "";
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 60) return "just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
}

function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

// ================================================================
// TOGGLE PROTECTION
// ================================================================

function updateToggleUI(enabled) {
    dom.toggleBtn.classList.toggle("active", enabled);
    dom.toggleBtn.setAttribute("aria-pressed", String(enabled));
    dom.toggleBtn.querySelector(".toggle-label").textContent =
        enabled ? "Protection Active" : "Protection Paused";
}

dom.toggleBtn.addEventListener("click", () => {
    chrome.storage.local.get("isEnabled", (data) => {
        const newState = data.isEnabled === false;
        chrome.storage.local.set({ isEnabled: newState });
        updateToggleUI(newState);

        // Notify content scripts
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, { type: "settingsUpdated" });
            }
        });

        showToast(newState ? "Protection enabled" : "Protection paused", newState ? "success" : "warning");
    });
});

// ================================================================
// CLEAR STATS
// ================================================================

dom.clearBtn.addEventListener("click", () => {
    chrome.storage.local.set({ totalScanned: 0, totalToxic: 0, messages: [] }, () => {
        renderStats({ totalScanned: 0, totalToxic: 0 });
        renderMessages([]);
        chrome.action.setBadgeText({ text: "" });
        showToast("Statistics cleared", "info");
    });
});

// ================================================================
// RESCAN PAGE
// ================================================================

dom.rescanBtn.addEventListener("click", () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
            chrome.tabs.sendMessage(tabs[0].id, { type: "rescanPage" });
            showToast("Rescanning page...", "info");
        }
    });
});

// ================================================================
// 1. "HIDE WORDS" SLIDE TOGGLE (Affects ALL words)
// ================================================================

function updateCensorUI(isShowing) {
    dom.censorBtn.classList.toggle("active", isShowing);
    dom.censorBtn.querySelector(".toggle-label").textContent = isShowing ? "Show Words" : "Hide Words";
    dom.censorBtn.setAttribute("aria-pressed", String(isShowing));
}

dom.censorBtn.addEventListener("click", () => {
    chrome.storage.local.get("showWords", (data) => {
        const newState = data.showWords !== true; // Toggle (default is false/hidden)
        chrome.storage.local.set({ showWords: newState });
        updateCensorUI(newState);
        
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                // Send specific message for the slide
                chrome.tabs.sendMessage(tabs[0].id, { type: "toggleGlobalCensor", state: newState });
            }
        });
        showToast(newState ? "All words revealed" : "All words censored", newState ? "warning" : "info");
    });
});


// ================================================================
// 2. EYE BUTTON TOGGLE (Affects ONLY high-toxicity messages)
// ================================================================

let isEyeOpen = false;

dom.uncensorBtn.addEventListener("click", () => {
    isEyeOpen = !isEyeOpen;
    
    // Optional: Change eye button color when active
    dom.uncensorBtn.style.color = isEyeOpen ? "var(--accent)" : "";
    dom.uncensorBtn.style.background = isEyeOpen ? "var(--accent-dim)" : "";

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
            // Send specific message for the eye button
            chrome.tabs.sendMessage(tabs[0].id, { type: "toggleEyeReveal", state: isEyeOpen });
        }
    });
    
    showToast(isEyeOpen ? "Revealing high-toxicity words" : "Hiding words again", isEyeOpen ? "warning" : "info");
});

// ================================================================
// THRESHOLD SLIDER
// ================================================================

dom.thresholdSlider.addEventListener("input", (e) => {
    const value = parseInt(e.target.value);
    dom.thresholdValue.textContent = value;
});

dom.thresholdSlider.addEventListener("change", (e) => {
    const value = parseInt(e.target.value);
    chrome.storage.local.set({ threshold: value });
    showToast(`Sensitivity set to ${value}`, "info");
});

// ================================================================
// WASM STATUS CHECK
// ================================================================

function checkWasmStatus() {
    chrome.runtime.sendMessage({ type: "getWasmStatus" }, (response) => {
        if (chrome.runtime.lastError) {
            setWasmStatus(false, "Unavailable");
            return;
        }

        if (response && response.ready) {
            setWasmStatus(true, "WASM Engine");
            dom.engineBadge.innerHTML = `<span class="engine-dot active"></span> WASM`;
            dom.engineBadge.classList.add("wasm");
        } else {
            setWasmStatus(false, response?.error || "JS Fallback");
            dom.engineBadge.innerHTML = `<span class="engine-dot"></span> JS Engine`;
        }
    });
}

function setWasmStatus(ready, label) {
    dom.wasmDot.classList.toggle("active", ready);
    dom.wasmLabel.textContent = label;
}

// ================================================================
// LOAD DATA ON POPUP OPEN
// ================================================================

function loadPopupData() {
    chrome.storage.local.get(
        ["totalScanned", "totalToxic", "messages", "isEnabled", "threshold", "showWords"],
        (data) => {
            renderStats(data);
            renderMessages(data.messages || []);
            updateToggleUI(data.isEnabled !== false);

            if (data.threshold) {
                dom.thresholdSlider.value = data.threshold;
                dom.thresholdValue.textContent = data.threshold;
            }
            
            // Load correct state for the Hide Words slide when popup opens
            updateCensorUI(data.showWords === true);
        }
    );

    checkWasmStatus();
}

// ================================================================
// INIT
// ================================================================

document.addEventListener("DOMContentLoaded", loadPopupData);