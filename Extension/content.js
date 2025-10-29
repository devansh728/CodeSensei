console.log('CodeSensei content script loaded');

// Function to find and extract code from GitHub
function findGitHubCode() {
    const codeContent = document.querySelector('.blob-code-content');
    if (codeContent) {
        chrome.runtime.sendMessage({
            type: 'send_page_context',
            text: codeContent.innerText
        });
    }
}

// Function to handle proofreading suggestions
function handleProofreadingSuggestions(corrections, textarea) {
    // Create a container for suggestions if it doesn't exist
    let suggestionsContainer = document.getElementById('codesensei-suggestions');
    if (!suggestionsContainer) {
        suggestionsContainer = document.createElement('div');
        suggestionsContainer.id = 'codesensei-suggestions';
        suggestionsContainer.className = 'mt-2 p-2 border rounded-lg bg-yellow-50';
        textarea.parentNode.insertBefore(suggestionsContainer, textarea.nextSibling);
    }

    // Clear previous suggestions
    suggestionsContainer.innerHTML = '';

    if (corrections && corrections.length > 0) {
        const title = document.createElement('div');
        title.className = 'font-medium text-gray-700 mb-1';
        title.textContent = 'CodeSensei Suggestions:';
        suggestionsContainer.appendChild(title);

        const list = document.createElement('ul');
        list.className = 'list-disc list-inside text-sm text-gray-600';
        
        corrections.forEach(correction => {
            const item = document.createElement('li');
            item.textContent = correction.suggestion;
            list.appendChild(item);
        });

        suggestionsContainer.appendChild(list);
        suggestionsContainer.style.display = 'block';
    } else {
        suggestionsContainer.style.display = 'none';
    }
}

// Add proofreading to GitHub comment areas
function setupProofreading() {
    document.addEventListener('focusout', async (e) => {
        if (e.target.matches('textarea[name="comment[body]"]')) {
            const textarea = e.target;
            const text = textarea.value;

            if (text.trim()) {
                chrome.runtime.sendMessage({
                    type: 'proofread_text',
                    text: text
                });
            }
        }
    });
}

// Listen for proofreading responses
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'proofread_response') {
        const textarea = document.querySelector('textarea[name="comment[body]"]:focus');
        if (textarea) {
            handleProofreadingSuggestions(message.corrections, textarea);
        }
    }
});

// Initialize functionality
document.addEventListener('DOMContentLoaded', () => {
    findGitHubCode();
    setupProofreading();
});

// Handle SPA navigation
let lastUrl = location.href;
new MutationObserver(() => {
    const url = location.href;
    if (url !== lastUrl) {
        lastUrl = url;
        findGitHubCode();
    }
}).observe(document, { subtree: true, childList: true });