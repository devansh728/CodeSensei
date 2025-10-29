// Create overlay for screenshot selection
function createOverlay() {
    const overlay = document.createElement('div');
    overlay.id = 'codesensei-screenshot-overlay';
    
    const selection = document.createElement('div');
    selection.id = 'codesensei-screenshot-selection';
    overlay.appendChild(selection);
    
    document.body.appendChild(overlay);
    return { overlay, selection };
}

// Initialize screenshot capture
function initScreenshotCapture() {
    const { overlay, selection } = createOverlay();
    let isSelecting = false;
    let startX, startY;

    function updateSelection(e) {
        if (!isSelecting) return;

        const currentX = e.clientX;
        const currentY = e.clientY;
        
        const width = Math.abs(currentX - startX);
        const height = Math.abs(currentY - startY);
        const left = Math.min(currentX, startX);
        const top = Math.min(currentY, startY);

        selection.style.left = left + 'px';
        selection.style.top = top + 'px';
        selection.style.width = width + 'px';
        selection.style.height = height + 'px';
        selection.style.display = 'block';
    }

    overlay.addEventListener('mousedown', (e) => {
        isSelecting = true;
        startX = e.clientX;
        startY = e.clientY;
        selection.style.display = 'none';
    });

    overlay.addEventListener('mousemove', updateSelection);

    overlay.addEventListener('mouseup', (e) => {
        isSelecting = false;
        const coords = selection.getBoundingClientRect();
        
        // Send coordinates to background script
        chrome.runtime.sendMessage({
            type: 'screenshot_coords',
            coords: {
                x: coords.x,
                y: coords.y,
                width: coords.width,
                height: coords.height
            }
        });

        // Clean up
        document.body.removeChild(overlay);
    });

    // Cancel on escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.body.removeChild(overlay);
            chrome.runtime.sendMessage({ type: 'screenshot_cancelled' });
        }
    }, { once: true });
}