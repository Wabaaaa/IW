(function () {
    "use strict";
    const CONFIG = { scanDelay: 800, minTextLength: 4, maxTextLength: 5000, scannedAttr: "data-scs-scanned" };
    const SCAN_SELECTORS = ["#content-text", '[data-testid="tweetText"]', ".md p", ".comment-body", "[class*='messageContent-']", "[role='article'] p", ".comment p", ".message-content", ".chat-message", ".post-content"];
    
    let isEnabled = true, threshold = 20, scanTimer = null;
    let showWords = false; 

    function injectStyles() {
        if (document.getElementById("scs-styles")) return;
        const style = document.createElement("style"); style.id = "scs-styles";
        style.textContent = `
            .scs-toxic-highlight { border-left: 3px solid #ff3b5c !important; background-color: rgba(255, 59, 92, 0.05) !important; }
            .scs-score-badge { font-size: 10px; color: #fff; background: #ff3b5c; padding: 1px 6px; border-radius: 3px; margin-left: 6px; font-weight: 600; pointer-events: none; }
            .scs-censored { background: #2a2a3a; color: #555; border-radius: 3px; padding: 0 2px; cursor: pointer; transition: all 0.2s; border: 1px solid transparent; user-select: none; }
            .scs-censored:hover { background: #3a3a4a; border-color: #ff3b5c; }
            .scs-censored.revealed { color: #ff3b5c; background: rgba(255, 59, 92, 0.1); border-color: #ff3b5c; }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    function setupRevealListener() {
        document.addEventListener("click", (e) => {
            if (e.target.classList.contains("scs-censored")) {
                const w = e.target.getAttribute("data-word");
                e.target.classList.toggle("revealed");
                e.target.textContent = e.target.classList.contains("revealed") ? w : "*".repeat(w.length);
                e.stopPropagation();
            }
        }, true);
    }

    function censorWordsJS(element, badWords) {
        if (badWords.length === 0) return;
        let html = element.innerHTML.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        badWords.sort((a, b) => b.length - a.length);
        badWords.forEach(word => {
            const regex = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\b`, 'gi');
            html = html.replace(regex, (match) => `<span class="scs-censored" data-word="${match.toLowerCase()}">${'*'.repeat(match.length)}</span>`);
        });
        element.innerHTML = html;
    }

    async function scanElement(el) {
        if (el.hasAttribute(CONFIG.scannedAttr) || el.closest(`[${CONFIG.scannedAttr}]`)) return;
        const text = el.textContent?.trim() || "";
        if (!text || text.length < CONFIG.minTextLength || text.length > CONFIG.maxTextLength) return;
        
        el.setAttribute(CONFIG.scannedAttr, "1");
        
        // FIX 1: SAVE ORIGINAL HTML to prevent duplication on refresh
        if (!el.dataset.scsOriginalHtml) {
            el.dataset.scsOriginalHtml = el.innerHTML;
        }

        chrome.storage.local.get("totalScanned", (d) => chrome.storage.local.set({ totalScanned: (d.totalScanned || 0) + 1 }));

        const response = await chrome.runtime.sendMessage({ type: "analyzeText", text });
        if (!response || !response.success) return;
        
        const { score, matchedWords, censoredHtml } = response.result;

        // RULE 1: If bad words found -> CENSOR THEM ALWAYS
        if (matchedWords.length > 0) {
            if (censoredHtml) {
                el.innerHTML = censoredHtml; 
            } else {
                censorWordsJS(el, matchedWords); 
            }

            // RULE 2: If "Show Words" slide is ON -> Force reveal mild words immediately
            if (showWords) {
                el.querySelectorAll('.scs-censored').forEach(span => {
                    // Only auto-reveal if it's NOT in a highly toxic box
                    if (!span.closest(".scs-toxic-highlight")) {
                        span.textContent = span.getAttribute('data-word');
                        span.classList.add('revealed');
                    }
                });
            }

            // RULE 3: ONLY add red highlight if score passes the Sensitivity Slider
            if (score >= threshold) {
                el.classList.add("scs-toxic-highlight");
                const badge = document.createElement("span");
                badge.className = "scs-score-badge";
                badge.textContent = `${score}% toxic`;
                el.appendChild(badge);

                chrome.runtime.sendMessage({ 
                    type: "logToxic", 
                    msg: { text: text.substring(0, 200), score, keywords: matchedWords, url: location.href, domain: location.hostname, timestamp: Date.now() } 
                });
            }
        }
    }

    async function scanPage() { if (!isEnabled) return; document.querySelectorAll(SCAN_SELECTORS.join(", ")).forEach(el => scanElement(el)); }
    function setupObserver() { new MutationObserver((mutations) => { if (!isEnabled) return; if (mutations.some(m => m.addedNodes.length > 0)) { clearTimeout(scanTimer); scanTimer = setTimeout(scanPage, CONFIG.scanDelay); } }).observe(document.body, { childList: true, subtree: true }); }

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        
        // COMMAND 1: The "Show Words" Slide was toggled
        if (message.type === "toggleGlobalCensor") {
            showWords = message.state; 
            
            document.querySelectorAll(".scs-censored").forEach(span => {
                // FIX 2: Use .closest() to check if this specific word is in a high-toxicity box
                const isInsideToxicBox = span.closest(".scs-toxic-highlight") !== null;
                
                // If it is NOT inside a toxic box (meaning it's below the slider limit)
                if (!isInsideToxicBox) {
                    const w = span.getAttribute("data-word");
                    if (showWords) { 
                        span.textContent = w; 
                        span.classList.add("revealed"); 
                    } else { 
                        span.textContent = "*".repeat(w.length); 
                        span.classList.remove("revealed"); 
                    }
                }
            });
        }

        // COMMAND 2: The "Eye" Button was clicked
        if (message.type === "toggleEyeReveal") {
            document.querySelectorAll(".scs-censored").forEach(span => {
                // FIX 2: Only target words INSIDE a high-toxicity box
                const isInsideToxicBox = span.closest(".scs-toxic-highlight") !== null;
                
                if (isInsideToxicBox) {
                    const w = span.getAttribute("data-word");
                    if (message.state) { 
                        span.textContent = w; 
                        span.classList.add("revealed");
                    } else { 
                        span.textContent = "*".repeat(w.length); 
                        span.classList.remove("revealed");
                    }
                }
            });
        }

        if (message.type === "rescanPage") {
            document.querySelectorAll(`[${CONFIG.scannedAttr}]`).forEach(el => { 
                // FIX 1: Restore the original HTML before rescanning to prevent duplication!
                if (el.dataset.scsOriginalHtml) {
                    el.innerHTML = el.dataset.scsOriginalHtml;
                    delete el.dataset.scsOriginalHtml;
                }
                
                el.removeAttribute(CONFIG.scannedAttr); 
                el.classList.remove("scs-toxic-highlight"); 
                el.querySelector(".scs-score-badge")?.remove(); 
            });
            scanPage();
        }
        return true;
    });

    chrome.storage.onChanged.addListener((changes) => {
        if (changes.isEnabled) isEnabled = changes.isEnabled.newValue !== false;
        if (changes.threshold) threshold = changes.threshold.newValue || 20;
        if (changes.showWords !== undefined) showWords = changes.showWords.newValue;
    });

    async function init() {
        if (!document.body || location.protocol === "chrome:") return;
        injectStyles();
        chrome.storage.local.get(["isEnabled", "threshold", "showWords"], (d) => { 
            isEnabled = d.isEnabled !== false; 
            threshold = d.threshold || 20; 
            showWords = d.showWords === true; 
        });
        setupRevealListener();
        setTimeout(scanPage, 1200);
        setupObserver();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();