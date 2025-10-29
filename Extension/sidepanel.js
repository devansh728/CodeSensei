// DOM Elements
const chatContainer = document.getElementById('chat-container');
const promptInput = document.getElementById('prompt-input');
const sendButton = document.getElementById('send-button');
const recordButton = document.getElementById('record-button');
const screenshotButton = document.getElementById('screenshot-button');
const screenshotCanvas = document.getElementById('screenshot-canvas');
const screenshotPreview = document.getElementById('screenshot-preview');
const screenshotPreviewContainer = document.getElementById('screenshot-preview-container');
const removeScreenshotButton = document.getElementById('remove-screenshot');
const socraticSlider = document.getElementById('socratic-slider');
const sliderValue = document.getElementById('slider-value');

let mediaRecorder = null;
let audioChunks = [];

// Render a chat message
function renderMessage(text, sender) {
    const messageDiv = document.createElement('div');
    const isUser = sender === 'user';
    
    // Style messages differently based on sender
    messageDiv.className = `
        my-2 p-4 rounded-lg shadow-md max-w-[80%] 
        ${isUser ? 
            'ml-auto bg-indigo-600 text-white' : 
            'mr-auto bg-white text-gray-700'
        }
    `;
    
    const messageText = document.createElement('p');
    messageText.className = 'whitespace-pre-wrap break-words';
    
    // Convert markdown-style bold to HTML
    text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    messageText.innerHTML = text;
    
    messageDiv.appendChild(messageText);
    chatContainer.appendChild(messageDiv);
    
    // Scroll to bottom
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

// Load chat history from storage
async function loadChatHistory() {
    const { chatHistory = [] } = await chrome.storage.local.get('chatHistory');
    
    // Clear current messages
    chatContainer.innerHTML = '';
    
    // Render each message from history
    chatHistory.forEach(msg => {
        renderMessage(msg.content, msg.role);
    });
}

// Handle voice recording
async function setupVoiceRecording() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);

        mediaRecorder.ondataavailable = (event) => {
            audioChunks.push(event.data);
        };

        mediaRecorder.onstop = async () => {
            const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
            audioChunks = [];

            // Send audio to background script
            chrome.runtime.sendMessage({
                type: 'submit_prompt',
                audio: await audioBlob.arrayBuffer()
            });

            // Update UI
            recordButton.classList.remove('bg-red-500');
            recordButton.querySelector('span').textContent = 'Record';
            promptInput.disabled = true;
            sendButton.disabled = true;
        };

    } catch (error) {
        console.error('Error setting up voice recording:', error);
        recordButton.disabled = true;
    }
}

// Handle screenshot processing
function processScreenshot(dataUrl, coords) {
    const img = new Image();
    img.src = dataUrl;
    
    img.onload = async () => {
        // Set canvas size to match selection
        screenshotCanvas.width = coords.width;
        screenshotCanvas.height = coords.height;
        
        // Crop the image
        const ctx = screenshotCanvas.getContext('2d');
        ctx.drawImage(img, 
            coords.x, coords.y, coords.width, coords.height,
            0, 0, coords.width, coords.height
        );
        
        // Get cropped image data
        const croppedDataUrl = screenshotCanvas.toDataURL();
        
        // Save screenshot and update UI
        await chrome.storage.local.set({ attachedScreenshot: croppedDataUrl });
        screenshotPreview.src = croppedDataUrl;
        screenshotPreviewContainer.classList.remove('hidden');
    };
}

// Event Listeners
recordButton.addEventListener('click', () => {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') {
        audioChunks = [];
        mediaRecorder.start();
        recordButton.classList.add('bg-red-500');
        recordButton.querySelector('span').textContent = 'Stop';
    } else {
        mediaRecorder.stop();
    }
});

screenshotButton.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'initiate_screenshot' });
});

removeScreenshotButton.addEventListener('click', async () => {
    await chrome.storage.local.remove('attachedScreenshot');
    screenshotPreviewContainer.classList.add('hidden');
});

// Handle send button click
sendButton.addEventListener('click', async () => {
    const text = promptInput.value.trim();
    if (!text) return;

    // Add user message to chat and disable input
    renderMessage(text, 'user');
    promptInput.value = '';
    promptInput.disabled = true;
    sendButton.disabled = true;

    // Send message to background script
    chrome.runtime.sendMessage({
        type: 'submit_prompt',
        text: text,
        sliderValue: parseInt(socraticSlider.value)
    });
});

// Handle Enter key
promptInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendButton.click();
    }
});

// Listen for messages from background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('Message received in sidepanel:', message);
    
    switch (message.type) {
        case 'model_response':
            renderMessage(message.text, 'model');
            // Re-enable input after receiving response
            promptInput.disabled = false;
            sendButton.disabled = false;
            promptInput.focus();
            break;
        case 'screenshot_data':
            processScreenshot(message.dataUrl, message.coords);
            break;
        default:
            console.log('Unknown message type:', message.type);
    }
});

// Update slider value display
socraticSlider.addEventListener('input', () => {
    const labels = ['Hint', 'Question', 'Suggestion', 'Example'];
    sliderValue.textContent = labels[socraticSlider.value - 1];
});

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    loadChatHistory();
    setupVoiceRecording();
    // Initialize slider value display
    const labels = ['Hint', 'Question', 'Suggestion', 'Example'];
    sliderValue.textContent = labels[socraticSlider.value - 1];
});