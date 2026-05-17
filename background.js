"use strict";

let dictionary = [];
let censorWasm = null;
let censorReady = false;

async function loadDictionary() {
    try {
        const url = chrome.runtime.getURL("badwords.json");
        const resp = await fetch(url);
        dictionary = await resp.json();
    } catch (e) { console.error("Failed to load JSON", e); }
}

async function initCensorWasm() {
    try {
        const glueUrl = chrome.runtime.getURL("censor_engine.js");
        const factory = await import(glueUrl);
        censorWasm = await factory.default();
        censorWasm._init_censor(); 
        censorReady = true;
    } catch (e) { /* WASM not compiled, JS fallback will handle it */ }
}

const CONTEXT_BOOSTERS = ["you are ", "you're ", "go ", "stupid ", "fucking "];

function getScore(text) {
    if (dictionary.length === 0) return { score: 0, matchedWords: [] };
    const lowerText = text.toLowerCase();
    let score = 0, matchedWords = [], contextBoosted = false;
    for (const p of CONTEXT_BOOSTERS) { if (lowerText.includes(p)) { contextBoosted = true; break; } }
    for (const item of dictionary) {
        const regex = new RegExp(`\\b${item.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
        if (regex.test(lowerText)) {
            score += contextBoosted ? Math.min(item.weight * 1.5, 100) : item.weight;
            matchedWords.push(item.word);
        }
    }
    return { score: Math.min(Math.round(score), 100), matchedWords: [...new Set(matchedWords)] };
}

function censorWithC(text) {
    if (!censorReady) return null;
    try {
        const enc = new TextEncoder(); const bytes = enc.encode(text);
        const inPtr = censorWasm._malloc(bytes.length + 1);
        new Uint8Array(censorWasm.HEAPU8.buffer, inPtr, bytes.length).set(bytes);
        censorWasm.HEAPU8[inPtr + bytes.length] = 0;
        const outSize = (bytes.length * 3) + 2048;
        const outPtr = censorWasm._malloc(outSize);
        censorWasm._censor_text(inPtr, bytes.length, outPtr, outSize);
        const htmlLen = censorWasm._get_html_len();
        const htmlBytes = new Uint8Array(censorWasm.HEAPU8.buffer, outPtr, htmlLen);
        const html = new TextDecoder().decode(htmlBytes);
        censorWasm._free(inPtr); censorWasm._free(outPtr);
        return html;
    } catch (e) { return null; }
}

loadDictionary();
initCensorWasm();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "analyzeText") {
        const { score, matchedWords } = getScore(message.text);
        const censoredHtml = censorWithC(message.text); 
        sendResponse({ success: true, result: { score, matchedWords, censoredHtml } });
        return true;
    }
    
    // FIX: Moved badge updating here so content.js doesn't crash
    if (message.type === "logToxic") {
        chrome.storage.local.get(["totalToxic", "messages"], (d) => {
            const totalToxic = (d.totalToxic || 0) + 1;
            const messages = [message.msg, ...(d.messages || [])].slice(0, 100);
            chrome.storage.local.set({ totalToxic, messages });
            const pageMessages = messages.filter(m => m.url === message.msg.url);
            chrome.action.setBadgeText({ text: pageMessages.length > 0 ? String(pageMessages.length) : "" });
            chrome.action.setBadgeBackgroundColor({ color: "#ff3b5c" });
        });
        return true;
    }
    
    if (message.type === "getStats") {
        chrome.storage.local.get(["totalScanned", "totalToxic", "messages", "isEnabled", "threshold", "showWords"], sendResponse);
        return true;
    }
    if (message.type === "clearStats") {
        chrome.storage.local.set({ totalScanned: 0, totalToxic: 0, messages: [] }, () => sendResponse({ success: true }));
        return true;
    }
});