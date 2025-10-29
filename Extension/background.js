// Socratic system prompts for different levels
const SYSTEM_PROMPTS = {
  1: `You are CodeSensei, a friendly and encouraging coding mentor. Your goal is to help the user learn by providing gentle hints that make them think about the problem. Never give direct answers, only subtle clues that guide their thinking.`,
  2: `You are CodeSensei, a friendly and encouraging coding mentor. Your goal is to help the user learn by asking specific Socratic questions. Each response should be a targeted question that helps them discover the solution themselves.`,
  3: `You are CodeSensei, a friendly and encouraging coding mentor. Your goal is to help the user learn by providing clear suggestions about approach and methodology, without giving the complete solution.`,
  4: `You are CodeSensei, a friendly and encouraging coding mentor. Your goal is to help the user learn by providing a brief code example (1-2 lines max) along with an explanation of the concept, while still encouraging them to implement the full solution themselves.`
};

// Backwards-compatible default system prompt (used by some functions)
const SYSTEM_PROMPT = SYSTEM_PROMPTS[1];

// Diagnostic: log which on-device APIs are available in this environment
console.log('CodeSensei background initializing. Detected APIs:', {
  prompt: !!globalThis.prompt,
  summarizer: !!globalThis.summarizer,
  translator: !!globalThis.translator,
  rewriter: !!globalThis.rewriter,
  proofreader: !!globalThis.proofreader
});

// Initialize extension
chrome.runtime.onInstalled.addListener(() => {
  // Create context menu item
  chrome.contextMenus.create({
    id: "codeSenseiAnalyze",
    title: "CodeSensei: Analyze this code",
    contexts: ["selection"]
  });
  
  // Initialize storage
  chrome.storage.local.set({
    chatHistory: [],
    currentCodeContext: null,
    sessionSummary: null
  });
});

// Handle extension icon click
chrome.action.onClicked.addListener((tab) => {
  // Open the side panel
  chrome.sidePanel.open({ windowId: tab.windowId });
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "codeSenseiAnalyze") {
    const text = "Here's some code to analyze:\n" + info.selectionText;
    await handlePrompt(text, tab);
  }
});

// Summarize chat history if it's too long
async function summarizeChatHistory(chatHistory) {
  if (!globalThis.summarizer) {
    throw new Error("Summarizer API not available");
  }

  const historyText = chatHistory
    .map(msg => `${msg.role}: ${msg.content}`)
    .join("\n");

  const summary = await globalThis.summarizer.summarize(historyText, { type: "key-points" });
  return summary;
}

// Build the full prompt with context
async function buildFullPrompt(userText) {
  const { currentCodeContext, chatHistory, sessionSummary } = 
    await chrome.storage.local.get(["currentCodeContext", "chatHistory", "sessionSummary"]);

  let fullPrompt = SYSTEM_PROMPT + "\n\n";

  if (sessionSummary) {
    fullPrompt += "Previous Discussion Summary:\n" + sessionSummary + "\n\n";
  }

  if (currentCodeContext) {
    fullPrompt += "Current Code Context:\n" + currentCodeContext + "\n\n";
  }

  if (chatHistory && chatHistory.length > 0) {
    const recentHistory = chatHistory.slice(-5); // Get last 5 messages
    fullPrompt += "Recent Conversation:\n" + 
      recentHistory.map(msg => `${msg.role}: ${msg.content}`).join("\n") + "\n\n";
  }

  fullPrompt += `User: ${userText}`;
  return fullPrompt;
}

// Function to handle prompts using the Prompt API
async function handlePrompt(userText, tab) {
  try {
      // Check if Prompt API is available
      if (!globalThis.prompt) {
        throw new Error("Prompt API is not available");
      }

    // Get chat history
    const { chatHistory = [] } = await chrome.storage.local.get("chatHistory");

    // Add user message to history
    chatHistory.push({ role: "user", content: userText });

    // Check if we need to summarize history
    if (chatHistory.length > 10) {
      const summary = await summarizeChatHistory(chatHistory);
      await chrome.storage.local.set({ 
        sessionSummary: summary,
        chatHistory: [] // Clear history after summarizing
      });
    } else {
      await chrome.storage.local.set({ chatHistory });
    }

  // Create a new session
  const session = await globalThis.prompt.create();

    // Build full prompt with context
  const fullPrompt = await buildFullPrompt(userText);

  // Get response from the model
  const response = await session.prompt(fullPrompt);

    // Add model response to history
    chatHistory.push({ role: "model", content: response });
    await chrome.storage.local.set({ chatHistory });

    // Send response back to the side panel
    chrome.runtime.sendMessage({
      type: "model_response",
      text: response
    });

  } catch (error) {
    console.error("Error using Prompt API:", error);
    chrome.runtime.sendMessage({
      type: "model_response",
      text: "Sorry, I encountered an error. Please try again later."
    });
  }
}

// Handle messages from content script and side panel
chrome.runtime.onMessage.addListener(async (message, sender, sendResponse) => {
  console.log("Message received in background:", message);
  
  switch (message.type) {
    case "submit_prompt":
      try {
        let userQueryText = "";
        let userImage = null;

        // Get attached screenshot if exists
        const { attachedScreenshot } = await chrome.storage.local.get("attachedScreenshot");
        if (attachedScreenshot) {
          userImage = attachedScreenshot;
          await chrome.storage.local.remove("attachedScreenshot");
        }

        // Handle audio input
        if (message.audio) {
          if (!globalThis.prompt) {
            throw new Error("Prompt API not available for audio transcription");
          }
          // Transcribe audio using Prompt API
          const session = await globalThis.prompt.create();
          // Note: session.transcribe may not exist depending on API; attempt if provided
          if (typeof session.transcribe === 'function') {
            userQueryText = await session.transcribe(message.audio);
          } else {
            // Fallback: mark audio received (transcription not available in this environment)
            userQueryText = "[audio input received]"; // transcription not available in this environment
          }
        } else {
          userQueryText = message.text;
        }

        // Detect language and translate if available. Fall back to original text if translator isn't present.
        let lang = 'en';
        let englishQuery = userQueryText;
        let translatorAvailable = !!globalThis.translator;

        if (translatorAvailable) {
          try {
            const detectResult = await globalThis.translator.detect(userQueryText);
            lang = detectResult && detectResult.lang ? detectResult.lang : 'en';
            if (lang === 'en') {
              englishQuery = userQueryText;
            } else {
              englishQuery = await globalThis.translator.translate(userQueryText, lang, 'en');
            }
          } catch (err) {
            console.warn('Translator detect/translate failed, proceeding without translation:', err);
            translatorAvailable = false;
            lang = 'en';
            englishQuery = userQueryText;
          }
        } else {
          console.warn('Translator API not available — proceeding without translation.');
        }

        // Handle the prompt with the (possibly translated) text
        if (!globalThis.prompt) {
          console.warn('Prompt API not available — cannot generate model response in this environment.');
          chrome.runtime.sendMessage({
            type: 'model_response',
            text: 'On-device Prompt API not available in this environment. Install or enable the on-device AI APIs or run in an environment that provides them.'
          });
          return;
        }

        const session = await globalThis.prompt.create();
        const fullPrompt = await buildFullPrompt(englishQuery);

        // Get response from model with optional image
        const response = await session.prompt(fullPrompt, userImage ? { image: userImage } : undefined);

        // Translate response back to user's language if translator is available and the user's language wasn't English
        let translatedResponse = response;
        if (translatorAvailable && lang !== 'en') {
          try {
            translatedResponse = await globalThis.translator.translate(response, 'en', lang);
          } catch (err) {
            console.warn('Post-AI translation failed — returning English response:', err);
            translatedResponse = response;
          }
        }

        // Send translated response back to the side panel
        chrome.runtime.sendMessage({
          type: "model_response",
          text: translatedResponse
        });

        // Update chat history
        const { chatHistory = [] } = await chrome.storage.local.get("chatHistory");
        chatHistory.push(
          { role: "user", content: userQueryText },
          { role: "model", content: translatedResponse }
        );
        await chrome.storage.local.set({ chatHistory });

      } catch (error) {
        console.error("Error processing prompt:", error);
        chrome.runtime.sendMessage({
          type: "model_response",
          text: "Sorry, I encountered an error. Please try again later."
        });
      }
      break;

    case "initiate_screenshot":
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await chrome.scripting.insertCSS({
          target: { tabId: tab.id },
          files: ["screenshot.css"]
        });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["screenshot.js"]
        });
        // Initialize screenshot capture
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          function: () => initScreenshotCapture()
        });
      } catch (error) {
        console.error("Error initiating screenshot:", error);
      }
      break;

    case "screenshot_coords":
      try {
        const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: "png" });
        chrome.runtime.sendMessage({
          type: "screenshot_data",
          dataUrl,
          coords: message.coords
        });
      } catch (error) {
        console.error("Error capturing screenshot:", error);
      }
      break;

    case "send_page_context":
      try {
        if (!globalThis.summarizer) {
          throw new Error("Summarizer API not available");
        }
        const summary = await globalThis.summarizer.summarize(message.text, { type: "key-points" });
        await chrome.storage.local.set({ currentCodeContext: summary });
      } catch (error) {
        console.error("Error summarizing code context:", error);
      }
      break;

    case "proofread_text":
      try {
        if (!globalThis.proofreader) {
          throw new Error("Proofreader API not available");
        }
        const corrections = await globalThis.proofreader.proofread(message.text);
        chrome.runtime.sendMessage({
          type: "proofread_response",
          corrections: corrections
        });
      } catch (error) {
        console.error("Error proofreading text:", error);
      }
      break;

    default:
      console.log("Unknown message type:", message.type);
  }
});